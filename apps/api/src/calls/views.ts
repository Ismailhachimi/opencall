import { Inject, Injectable } from '@nestjs/common';
import {
  atLeast,
  type CallDetailView,
  type CallView,
  type InsightView,
  type LiveState,
  type PersonRef,
  type ReasonKind,
  type RecordingView,
  type RequestView,
  type ReviewView,
  type Role,
  recordingGap,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { aliasedTable, and, asc, desc, eq, gt, inArray, ne, or, type SQL, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { expiresAt } from '../privacy/expiry.js';
import { PhoneRules } from '../privacy/rules.js';
import { PrivacySettings } from '../privacy/settings.js';
import { captureNow } from './capture.js';
import { breaksOf } from './whole-recording.js';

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
  callRequests,
  callReviews,
  topics,
  privacySettings,
  prompts,
} = schema;
const agent = aliasedTable(members, 'agent');
const agentUser = aliasedTable(user, 'agent_user');
const assignee = aliasedTable(members, 'assignee');
const assigneeUser = aliasedTable(user, 'assignee_user');

const seconds = (from: Date | null, to: Date | null) =>
  from && to ? Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000)) : 0;
const ref = (p: { id: string | null; name: string | null } | null): PersonRef | null =>
  p?.id && p.name ? { id: p.id, name: p.name } : null;
const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 200 ? `${line.slice(0, 199).trimEnd()}…` : line;
};

export const contactName = (c: { firstName: string; lastName: string; company: string }, remote: string) =>
  `${c.firstName} ${c.lastName}`.trim() || c.company || remote;

/** Who is reading. A summary tells what was said: like a recording, it is for those who had the conversation. */
export type Viewer = { memberId: string; role: Role };
export interface Reason {
  kind: ReasonKind;
  text: string;
  at: Date;
}
/** The most recent one. At the same moment, the first of the list. */
export const latest = (reasons: (Reason | undefined)[]): Reason | undefined =>
  reasons.reduce((best, r) => (r && (!best || r.at > best.at) ? r : best), undefined);

/** They hung up during the greeting: there is nothing to show. */
const requestView = (r: (RequestView & { talkingAt: Date | null }) | null): RequestView | null =>
  r?.talkingAt ? { note: r.note, danger: r.danger, confirmed: r.confirmed, unanswered: r.unanswered } : null;

/** Reads calls, shaped for the browser. */
@Injectable()
export class CallViews {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly privacy: PrivacySettings,
    private readonly rules: PhoneRules,
  ) {}

  /** Without a `viewer`, nothing that comes from a conversation is shown. */
  async find(where: SQL | undefined, limit = 100, viewer?: Viewer): Promise<CallView[]> {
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
        voicemail: sql<{
          at: string;
          ms: number;
        } | null>`(select json_build_object('at', coalesce(${recordings.speechAt}, ${recordings.startedAt}, ${recordings.createdAt}), 'ms', ${recordings.durationMs})
          from ${recordings} where ${recordings.callId} = ${calls.id} and ${recordings.kind} = 'voicemail' order by ${recordings.id} limit 1)`,
        request: {
          talkingAt: callRequests.talkingAt,
          note: callRequests.note,
          danger: callRequests.danger,
          confirmed: callRequests.confirmed,
          unanswered: callRequests.unanswered,
        },
        hasRecording: sql<boolean>`exists (select 1 from ${recordings} where ${recordings.callId} = ${calls.id} and ${recordings.status} = 'ready' and (${recordings.kind} = 'voicemail' or ${calls.capture} <> 'refused'))`,
      })
      .from(calls)
      .leftJoin(numbers, eq(numbers.id, calls.numberId))
      .leftJoin(contacts, eq(contacts.id, calls.contactId))
      .leftJoin(callRequests, eq(callRequests.callId, calls.id))
      .leftJoin(agent, eq(agent.id, calls.agentId))
      .leftJoin(agentUser, eq(agentUser.id, agent.userId))
      .leftJoin(assignee, eq(assignee.id, calls.assigneeId))
      .leftJoin(assigneeUser, eq(assigneeUser.id, assignee.userId))
      .where(where)
      .orderBy(desc(calls.id))
      .limit(limit);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.call.id);
    const [tagRows, reasons] = await Promise.all([
      this.db
        .select({ callId: callTags.callId, id: tags.id, name: tags.name, color: tags.color })
        .from(callTags)
        .innerJoin(tags, eq(tags.id, callTags.tagId))
        .where(inArray(callTags.callId, ids)),
      this.reasons(ids, viewer),
    ]);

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
            name: contactName(contact, call.remote),
            company: contact.company,
          }
        : null,
      agent: ref(r.agent),
      assignee: ref(r.assignee),
      onHold: call.onHold,
      onHoldSince: call.onHoldSince?.toISOString() ?? null,
      onHoldSec: Math.round(call.onHoldMs / 1000),
      onHoldCount: call.onHoldCount,
      leftOnHold: call.leftOnHold,
      startedAt: call.startedAt.toISOString(),
      answeredAt: call.answeredAt?.toISOString() ?? null,
      endedAt: call.endedAt?.toISOString() ?? null,
      archivedAt: call.archivedAt?.toISOString() ?? null,
      talkSec: seconds(call.answeredAt, call.endedAt),
      waitSec: seconds(
        call.startedAt,
        call.answeredAt ?? r.request?.talkingAt ?? (r.voicemail ? new Date(r.voicemail.at) : call.endedAt),
      ),
      voicemailSec: Math.floor((r.voicemail?.ms ?? 0) / 1000),
      hasRecording: r.hasRecording,
      capture:
        call.status === 'ended'
          ? call.capture
          : captureNow({ capture: call.capture, neverRecord: !!r.neverRecord }),
      why: reasons.get(call.id)?.text ?? null,
      whyKind: reasons.get(call.id)?.kind ?? null,
      whyAt: reasons.get(call.id)?.at.toISOString() ?? null,
      request: requestView(r.request),
      noteCount: r.noteCount,
      tags: tagRows.filter((t) => t.callId === call.id).map(({ id, name, color }) => ({ id, name, color })),
    }));
  }

  /**
   * Why these people called: our latest note, what they asked the assistant, the words of the voicemail or the line of
   * the summary, whichever is the most recent. The last three are as old as the call, unless somebody corrected the summary since. That line is for the
   * whole team when a person wrote it and no model did, like a note.
   */
  async reasons(callIds: string[], viewer?: Viewer): Promise<Map<string, Reason>> {
    if (!callIds.length) return new Map();
    const mayRead = !viewer
      ? sql`c.answered_at is null`
      : atLeast(viewer.role, 'supervisor')
        ? sql`true`
        : this.heardBy(viewer.memberId);
    const { rows } = await this.db.execute<{
      id: string;
      note: string | null;
      notedAt: string | null;
      voicemail: string | null;
      request: string | null;
      summary: string | null;
      startedAt: string;
      correctedAt: string | null;
    }>(sql`
      select c.id, c.started_at as "startedAt", n.body as note, n.created_at as "notedAt", i.why as summary,
        i.corrected_at as "correctedAt",
        (select q.note->>'want' from call_requests q where q.call_id = c.id) as request,
        (select left(t.body, 300) from transcripts t join recordings r on r.id = t.recording_id
          where t.call_id = c.id and r.kind = 'voicemail' and t.status = 'done' order by r.id desc limit 1) as voicemail
      from calls c
      left join lateral (select left(n.body, 300) as body, n.created_at from notes n
        where n.call_id = c.id order by n.id desc limit 1) n on true
      left join lateral (select left(i.content->>'why', 300) as why, i.corrected_at from call_insights i
        where i.call_id = c.id and (i.status <> 'done' or ${mayRead})) i on true
      where c.id = any(${sql.param(callIds)}::uuid[])`);
    const found = new Map<string, Reason>();
    const reason = (kind: ReasonKind, text: string | null, at: string | null): Reason | undefined =>
      text?.trim() && at ? { kind, text: oneLine(text), at: new Date(at) } : undefined;
    for (const row of rows) {
      const best = latest([
        reason('note', row.note, row.notedAt),
        reason('request', row.request, row.startedAt),
        reason('voicemail', row.voicemail, row.startedAt),
        reason('summary', row.summary, row.correctedAt ?? row.startedAt),
      ]);
      if (best) found.set(row.id, best);
    }
    return found;
  }

  /** What these callers asked the assistant. Nobody had the conversation: it is for the whole team. */
  async requests(callIds: string[]): Promise<Map<string, RequestView>> {
    const rows = callIds.length
      ? await this.db.select().from(callRequests).where(inArray(callRequests.callId, callIds))
      : [];
    return new Map(rows.flatMap((r) => (r.talkingAt ? [[r.callId, requestView(r)!]] : [])));
  }

  /** The person had this conversation, or nobody did: a voicemail is for the whole team. `c` is the call. */
  heardBy(memberId: string): SQL {
    return sql`(c.answered_at is null or c.agent_id = ${memberId}::uuid or exists (
      select 1 from call_transfers t where t.call_id = c.id and (t.from_id = ${memberId}::uuid
        or t.to_id = ${memberId}::uuid and t.status in ('accepted', 'completed'))))`;
  }

  /** Conversations that this person can listen to now. Messages have their own list. */
  recorded(viewer: Viewer & { workspaceId: string }): SQL {
    return sql`${calls.id} in (select c.id from calls c join recordings r on r.call_id = c.id
      where c.workspace_id = ${viewer.workspaceId}::uuid and r.kind = 'call' and r.status = 'ready'
        and c.capture <> 'refused'
        and ${atLeast(viewer.role, 'supervisor') ? sql`true` : this.heardBy(viewer.memberId)})`;
  }

  /** Whether this person may listen to the conversation, and read what was said. */
  async mayHear(viewer: Viewer & { workspaceId: string }, callId: string): Promise<boolean> {
    const { rows } = await this.db.execute(sql`
      select 1 from calls c where c.id = ${callId}::uuid and c.workspace_id = ${viewer.workspaceId}::uuid
        and ${atLeast(viewer.role, 'supervisor') ? sql`true` : this.heardBy(viewer.memberId)}`);
    return rows.length > 0;
  }

  async detail(workspaceId: string, id: string, viewer?: Viewer): Promise<CallDetailView | null> {
    const [call] = await this.find(and(eq(calls.id, id), eq(calls.workspaceId, workspaceId)), 1, viewer);
    if (!call) return null;
    const [[kept], days, rule, recordingRows, noteRows, eventRows, insight, reviews, [request]] =
      await Promise.all([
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
        this.db.select({ lines: callRequests.lines }).from(callRequests).where(eq(callRequests.callId, id)),
      ]);
    return {
      ...call,
      recordings: recordingRows
        // Refused a second ago: the file is being closed, then deleted.
        .filter((r) => r.status !== 'joined' && (r.kind === 'voicemail' || call.capture !== 'refused'))
        .map((r) => ({
          id: r.id,
          kind: r.kind,
          status: r.status as RecordingView['status'],
          durationMs: r.durationMs,
          startedAt: r.startedAt?.toISOString() ?? null,
          breaks: breaksOf(
            r,
            eventRows.map((e) => e.event),
          ),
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
      talk: request?.lines ?? [],
      insight,
      reviews,
      holdUntil: kept!.holdUntil?.toISOString() ?? null,
      holdReason: kept!.holdReason,
      doNotCall: rule.doNotCall,
    };
  }

  private async liveExtras(call: CallView) {
    const [row] = await this.db
      .select({
        noticeAt: calls.noticeAt,
        guidePath: numbers.guidePath,
        recordMode: numbers.recordMode,
        hasNotice: sql<boolean>`exists (select 1 from ${prompts} where ${prompts.numberId} = ${numbers.id} and ${prompts.kind} = 'notice')`,
        lastPart: sql<
          string | null
        >`(select ${recordings.status} from ${recordings} where ${recordings.callId} = ${calls.id} and ${recordings.kind} = 'call' order by ${recordings.createdAt} desc limit 1)`,
        transcribed: sql<boolean>`coalesce(${privacySettings.transcription} and ${numbers.analyseCalls}, false)`,
      })
      .from(calls)
      .leftJoin(numbers, eq(numbers.id, calls.numberId))
      .leftJoin(privacySettings, eq(privacySettings.workspaceId, calls.workspaceId))
      .where(eq(calls.id, call.id));
    return {
      noticeGiven: call.capture !== 'eligible' || !!row?.noticeAt,
      recordingGap:
        call.capture === 'none' && row?.recordMode
          ? recordingGap({
              recordMode: row.recordMode,
              hasNotice: row.hasNotice,
              direction: call.direction,
            })
          : null,
      recordingFailed: call.capture === 'recording' && row?.lastPart === 'failed',
      guidePath: row?.guidePath ?? null,
      transcribed: row?.transcribed ?? false,
    };
  }

  /** What the call was about. The private advice is never read here: see conversation/coaching. */
  async insight(workspaceId: string, callId: string): Promise<InsightView | null> {
    const [row] = await this.db
      .select({
        insight: callInsights,
        topic: { id: topics.id, name: topics.name },
        correctedBy: user.name,
      })
      .from(callInsights)
      .leftJoin(topics, eq(topics.id, callInsights.topicId))
      .leftJoin(members, eq(members.id, callInsights.correctedBy))
      .leftJoin(user, eq(user.id, members.userId))
      .where(and(eq(callInsights.callId, callId), eq(callInsights.workspaceId, workspaceId)));
    if (!row) return null;
    const { status, reason, content, nextStep, nextStepDue, nextStepDoneAt, messageDoneAt, model } =
      row.insight;
    return {
      status,
      reason,
      content,
      topic: row.topic,
      nextStep: nextStep
        ? {
            text: nextStep,
            // A day, kept as noon UTC of that day.
            due: nextStepDue?.toISOString().slice(0, 10) ?? null,
            doneAt: nextStepDoneAt?.toISOString() ?? null,
          }
        : null,
      messageDoneAt: messageDoneAt?.toISOString() ?? null,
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
    const [ringRows, transferRows, [paused]] = await Promise.all([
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
      this.db
        .select({ until: members.pausedUntil })
        .from(members)
        .where(and(eq(members.id, memberId), gt(members.pausedUntil, new Date()))),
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
      pausedUntil: mine ? null : (paused?.until?.toISOString() ?? null),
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
