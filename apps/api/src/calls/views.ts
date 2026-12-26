import { Inject, Injectable } from '@nestjs/common';
import type {
  CallDetailView,
  CallView,
  InsightView,
  LiveState,
  PersonRef,
  ReviewView,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { aliasedTable, and, asc, desc, eq, gt, inArray, ne, or, type SQL, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { expiresAt } from '../privacy/expiry.js';
import { PhoneRules } from '../privacy/rules.js';
import { PrivacySettings } from '../privacy/settings.js';
import { captureNow } from './capture.js';

const {
  calls,
  numbers,
  contacts,
  members,
  user,
  callRings,
  callTransfers,
  callTags,
  tags,
  notes,
  recordings,
  callEvents,
  callInsights,
  callReviews,
  topics,
  workspaces,
} = schema;
const agent = aliasedTable(members, 'agent');
const agentUser = aliasedTable(user, 'agent_user');
const assignee = aliasedTable(members, 'assignee');
const assigneeUser = aliasedTable(user, 'assignee_user');

const seconds = (from: Date | null, to: Date | null) =>
  from && to ? Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000)) : 0;
const ref = (p: { id: string | null; name: string | null } | null): PersonRef | null =>
  p?.id && p.name ? { id: p.id, name: p.name } : null;

/** Reads calls, shaped for the browser. */
@Injectable()
export class CallViews {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly privacy: PrivacySettings,
    private readonly rules: PhoneRules,
  ) {}

  async find(where: SQL | undefined, limit = 100): Promise<CallView[]> {
    const rows = await this.db
      .select({
        call: calls,
        number: { id: numbers.id, e164: numbers.e164, label: numbers.label },
        contact: {
          id: contacts.id,
          firstName: contacts.firstName,
          lastName: contacts.lastName,
          company: contacts.company,
        },
        agent: { id: agent.id, name: agentUser.name },
        neverRecord: agent.neverRecord,
        assignee: { id: assignee.id, name: assigneeUser.name },
        noteCount: sql<number>`(select count(*)::int from ${notes} where ${notes.callId} = ${calls.id})`,
        hasRecording: sql<boolean>`exists (select 1 from ${recordings} where ${recordings.callId} = ${calls.id} and ${recordings.status} = 'ready' and (${recordings.kind} = 'voicemail' or ${calls.capture} <> 'refused'))`,
      })
      .from(calls)
      .leftJoin(numbers, eq(numbers.id, calls.numberId))
      .leftJoin(contacts, eq(contacts.id, calls.contactId))
      .leftJoin(agent, eq(agent.id, calls.agentId))
      .leftJoin(agentUser, eq(agentUser.id, agent.userId))
      .leftJoin(assignee, eq(assignee.id, calls.assigneeId))
      .leftJoin(assigneeUser, eq(assigneeUser.id, assignee.userId))
      .where(where)
      .orderBy(desc(calls.id))
      .limit(limit);
    if (!rows.length) return [];
    const tagRows = await this.db
      .select({ callId: callTags.callId, id: tags.id, name: tags.name, color: tags.color })
      .from(callTags)
      .innerJoin(tags, eq(tags.id, callTags.tagId))
      .where(
        inArray(
          callTags.callId,
          rows.map((r) => r.call.id),
        ),
      );

    return rows.map(({ call, contact, ...r }) => ({
      id: call.id,
      direction: call.direction,
      status: call.status,
      outcome: call.outcome,
      missedReason: call.missedReason,
      remote: call.remote,
      number: r.number?.id ? r.number : null,
      contact: contact?.id
        ? {
            id: contact.id,
            name: `${contact.firstName} ${contact.lastName}`.trim() || contact.company || call.remote,
            company: contact.company,
          }
        : null,
      agent: ref(r.agent),
      assignee: ref(r.assignee),
      onHold: call.onHold,
      startedAt: call.startedAt.toISOString(),
      answeredAt: call.answeredAt?.toISOString() ?? null,
      endedAt: call.endedAt?.toISOString() ?? null,
      archivedAt: call.archivedAt?.toISOString() ?? null,
      talkSec: seconds(call.answeredAt, call.endedAt),
      waitSec: seconds(call.startedAt, call.answeredAt ?? call.endedAt),
      hasRecording: r.hasRecording,
      capture:
        call.status === 'ended'
          ? call.capture
          : captureNow({ capture: call.capture, onHold: call.onHold, neverRecord: !!r.neverRecord }),
      why: null,
      noteCount: r.noteCount,
      tags: tagRows.filter((t) => t.callId === call.id).map(({ id, name, color }) => ({ id, name, color })),
    }));
  }

  async detail(workspaceId: string, id: string): Promise<CallDetailView | null> {
    const [call] = await this.find(and(eq(calls.id, id), eq(calls.workspaceId, workspaceId)), 1);
    if (!call) return null;
    const [[kept], days, rule, recordingRows, noteRows, eventRows, insight, reviews] = await Promise.all([
      this.db
        .select({ startedAt: calls.startedAt, holdUntil: calls.holdUntil, holdReason: calls.holdReason })
        .from(calls)
        .where(eq(calls.id, id)),
      this.privacy.settings(workspaceId),
      this.rules.of(workspaceId, call.remote),
      this.db.select().from(recordings).where(eq(recordings.callId, id)).orderBy(asc(recordings.id)),
      this.db
        .select({ note: notes, author: user.name })
        .from(notes)
        .leftJoin(members, eq(members.id, notes.authorId))
        .leftJoin(user, eq(user.id, members.userId))
        .where(eq(notes.callId, id))
        .orderBy(asc(notes.id)),
      this.db
        .select({ event: callEvents, actor: user.name })
        .from(callEvents)
        .leftJoin(members, eq(members.id, callEvents.actorId))
        .leftJoin(user, eq(user.id, members.userId))
        .where(eq(callEvents.callId, id))
        .orderBy(asc(callEvents.id)),
      this.insight(workspaceId, id),
      this.reviews(and(eq(callReviews.callId, id), eq(callReviews.workspaceId, workspaceId))),
    ]);
    return {
      ...call,
      recordings: recordingRows
        // Refused a second ago: the file is being closed, then deleted.
        .filter((r) => r.kind === 'voicemail' || call.capture !== 'refused')
        .map((r) => ({
          id: r.id,
          kind: r.kind,
          status: r.status,
          durationMs: r.durationMs,
          separated: r.separated,
          peaks: r.peaks,
          expiresAt: expiresAt(r, kept!, days).toISOString(),
        })),
      notes: noteRows.map(({ note, author }) => ({
        id: note.id,
        author: author ?? '',
        body: note.body,
        atMs: note.atMs,
        createdAt: note.createdAt.toISOString(),
      })),
      events: eventRows.map(({ event, actor }) => ({
        id: event.id,
        type: event.type,
        actor,
        data: event.data,
        createdAt: event.createdAt.toISOString(),
      })),
      insight,
      reviews,
      holdUntil: kept!.holdUntil?.toISOString() ?? null,
      holdReason: kept!.holdReason,
      doNotCall: rule.doNotCall,
    };
  }

  private async liveExtras(call: CallView) {
    const [row] = await this.db
      .select({ noticeAt: calls.noticeAt, guidePath: numbers.guidePath })
      .from(calls)
      .leftJoin(numbers, eq(numbers.id, calls.numberId))
      .where(eq(calls.id, call.id));
    return {
      noticeGiven: call.capture !== 'eligible' || !!row?.noticeAt,
      guidePath: row?.guidePath ?? null,
    };
  }

  /** What the call was about. The private advice is never read here: see conversation/coaching. */
  async insight(workspaceId: string, callId: string): Promise<InsightView | null> {
    const [row] = await this.db
      .select({
        insight: callInsights,
        topic: { id: topics.id, name: topics.name },
        due: sql<
          string | null
        >`to_char(${callInsights.nextStepDue} at time zone ${workspaces.timezone}, 'YYYY-MM-DD')`,
        correctedBy: user.name,
      })
      .from(callInsights)
      .innerJoin(workspaces, eq(workspaces.id, callInsights.workspaceId))
      .leftJoin(topics, eq(topics.id, callInsights.topicId))
      .leftJoin(members, eq(members.id, callInsights.correctedBy))
      .leftJoin(user, eq(user.id, members.userId))
      .where(and(eq(callInsights.callId, callId), eq(callInsights.workspaceId, workspaceId)));
    if (!row) return null;
    const { status, reason, content, nextStep, nextStepDoneAt, model } = row.insight;
    return {
      status,
      reason,
      content,
      topic: row.topic,
      nextStep: nextStep
        ? { text: nextStep, due: row.due, doneAt: nextStepDoneAt?.toISOString() ?? null }
        : null,
      correctedBy: row.correctedBy,
      generatedBy: model,
    };
  }

  /** Written by people about people, newest last. */
  async reviews(where: SQL | undefined, limit = 50): Promise<ReviewView[]> {
    const reviewer = aliasedTable(members, 'reviewer');
    const reviewerUser = aliasedTable(user, 'reviewer_user');
    const member = aliasedTable(members, 'reviewed');
    const memberUser = aliasedTable(user, 'reviewed_user');
    const rows = await this.db
      .select({
        review: callReviews,
        reviewer: { id: reviewer.id, name: reviewerUser.name },
        member: { id: member.id, name: memberUser.name },
      })
      .from(callReviews)
      .leftJoin(reviewer, eq(reviewer.id, callReviews.reviewerId))
      .leftJoin(reviewerUser, eq(reviewerUser.id, reviewer.userId))
      .leftJoin(member, eq(member.id, callReviews.memberId))
      .leftJoin(memberUser, eq(memberUser.id, member.userId))
      .where(where)
      .orderBy(desc(callReviews.id))
      .limit(limit);
    return rows.reverse().map(({ review, ...r }) => ({
      id: review.id,
      callId: review.callId,
      reviewer: ref(r.reviewer),
      member: ref(r.member),
      good: review.good,
      improve: review.improve,
      readAt: review.readAt?.toISOString() ?? null,
      createdAt: review.createdAt.toISOString(),
    }));
  }

  /** The whole softphone state of one member. */
  async live(memberId: string): Promise<LiveState> {
    const from = aliasedTable(members, 'from_member');
    const fromUser = aliasedTable(user, 'from_user');
    const to = aliasedTable(members, 'to_member');
    const toUser = aliasedTable(user, 'to_user');
    const [ringRows, transferRows] = await Promise.all([
      this.db
        .select({ ring: callRings })
        .from(callRings)
        .innerJoin(calls, eq(calls.id, callRings.callId))
        .where(
          and(
            eq(callRings.memberId, memberId),
            eq(callRings.state, 'ringing'),
            gt(callRings.expiresAt, new Date()),
            ne(calls.status, 'ended'),
          ),
        ),
      this.db
        .select({
          transfer: callTransfers,
          from: { id: from.id, name: fromUser.name },
          to: { id: to.id, name: toUser.name },
          agentId: calls.agentId,
        })
        .from(callTransfers)
        .innerJoin(calls, eq(calls.id, callTransfers.callId))
        .innerJoin(from, eq(from.id, callTransfers.fromId))
        .innerJoin(fromUser, eq(fromUser.id, from.userId))
        .innerJoin(to, eq(to.id, callTransfers.toId))
        .innerJoin(toUser, eq(toUser.id, to.userId))
        .where(
          and(
            inArray(callTransfers.status, ['pending', 'accepted']),
            ne(calls.status, 'ended'),
            or(eq(callTransfers.fromId, memberId), eq(callTransfers.toId, memberId)),
          ),
        ),
    ]);
    const consulting = transferRows.find(
      (t) => t.transfer.toId === memberId && t.transfer.status === 'accepted',
    );
    const [mine] = await this.find(
      and(
        ne(calls.status, 'ended'),
        consulting ? eq(calls.id, consulting.transfer.callId) : eq(calls.agentId, memberId),
      ),
      1,
    );
    const ringing = await this.find(
      ringRows.length
        ? inArray(
            calls.id,
            ringRows.map((r) => r.ring.callId),
          )
        : sql`false`,
    );
    const describe = (callId: string) => {
      const t = transferRows.find((r) => r.transfer.callId === callId);
      if (!t) return null;
      const { id, mode, status } = t.transfer;
      return { id, mode, from: t.from, to: t.to, status: status as 'pending' | 'accepted' };
    };
    return {
      current: mine ? { ...mine, transfer: describe(mine.id), ...(await this.liveExtras(mine)) } : null,
      ringing: ringing.map((call) => {
        const { ring } = ringRows.find((r) => r.ring.callId === call.id)!;
        return {
          ...call,
          ring: {
            kind: ring.kind,
            from: describe(call.id)?.from.name ?? null,
            expiresAt: ring.expiresAt.toISOString(),
          },
        };
      }),
    };
  }
}
