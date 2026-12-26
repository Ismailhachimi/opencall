import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  atLeast,
  type CallbacksView,
  type MissedPerson,
  openRanges,
  type PersonRef,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Context } from '../auth/context.js';
import { CallViews, contactName, latest, type Viewer } from '../calls/views.js';
import { DB } from '../common/infra.module.js';
import { PhoneRules } from '../privacy/rules.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from '../workspace/directory.js';
import {
  callable,
  dueDay,
  ended,
  LOOKBACK_DAYS,
  missed,
  reached,
  readWeeks,
  type Scope,
  source,
} from './sets.js';

const { calls, contacts, members, numbers, user } = schema;
/** Somebody we have not spoken with since `since`, their first unanswered call. */
export interface Waiting {
  remote: string;
  since: Date;
}

/** The people to call back, and what we promised on the phone. */
@Injectable()
export class Callbacks {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly views: CallViews,
    private readonly directory: Directory,
    private readonly realtime: Realtime,
    private readonly rules: PhoneRules,
  ) {}

  async view(ctx: Context, now = new Date()): Promise<CallbacksView> {
    const { scope } = await readWeeks(this.db, ctx.workspaceId, {}, now);
    const [people, promises] = await Promise.all([this.people(scope, ctx), this.promises(scope, ctx)]);
    return { people, promises };
  }

  /** One line per person, longest wait first, after those who said that somebody may be hurt. Marking their calls done takes them off the list. */
  async people(scope: Scope, viewer: Viewer): Promise<MissedPerson[]> {
    const { rows } = await this.db.execute<{ remote: string; since: string }>(sql`
      select remote, min(started_at) as since
      from (
        select c.*, ${missed} as missed, bool_or(${missed}) over (partition by c.remote) as concerned,
          max(c.started_at) filter (where ${reached(scope)}) over (partition by c.remote) as reached_at
        from calls c
        where ${ended(scope)} and ${callable} and c.started_at < ${scope.now}
          and c.started_at >= ${scope.now}::timestamptz - make_interval(days => ${LOOKBACK_DAYS}::int)
      ) c
      where concerned and missed and archived_at is null and (reached_at is null or started_at > reached_at)
      group by remote`);
    const people = await this.describe(
      scope,
      viewer,
      rows.map((r) => ({ remote: r.remote, since: new Date(r.since) })),
    );
    const danger = (p: MissedPerson) => Number(!!p.request?.danger);
    return people.sort(
      (a, b) => danger(b) - danger(a) || b.waitingSec - a.waitingSec || a.since.localeCompare(b.since),
    );
  }

  /** Everything the person who calls back needs to know, in the order given. */
  async describe(scope: Scope, viewer: Viewer, waiting: Waiting[]): Promise<MissedPerson[]> {
    if (!waiting.length) return [];
    const { workspaceId, now } = scope;
    const remotes = waiting.map((w) => w.remote);
    const { rows } = await this.db.execute<{
      id: string;
      remote: string;
      missed: boolean;
      direction: string;
      startedAt: string;
      numberId: string | null;
      contactId: string | null;
      agentId: string | null;
      assigneeId: string | null;
      talkSec: number;
    }>(sql`
      select c.id, c.remote, ${missed} as missed, c.direction, c.started_at as "startedAt", c.number_id as "numberId",
        coalesce(round(extract(epoch from c.ended_at - c.answered_at)), 0)::int as "talkSec",
        c.contact_id as "contactId", c.agent_id as "agentId", c.assignee_id as "assigneeId"
      from unnest(${sql.param(remotes)}::text[], ${sql.param(waiting.map((w) => w.since.toISOString()))}::timestamptz[])
        as p(remote, since)
      join calls c on c.remote = p.remote and c.started_at >= p.since
      where ${ended(scope)} and c.started_at < ${now} order by c.started_at desc, c.id desc`);
    const [numberRows, contactRows, memberRows, blocked, reasons, requests] = await Promise.all([
      this.db.select().from(numbers).where(eq(numbers.workspaceId, workspaceId)),
      this.db
        .select()
        .from(contacts)
        .where(
          and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids(rows.map((r) => r.contactId)))),
        ),
      this.db
        .select({ id: members.id, name: user.name, removedAt: members.removedAt })
        .from(members)
        .innerJoin(user, eq(user.id, members.userId))
        .where(eq(members.workspaceId, workspaceId)),
      this.rules.doNotCall(workspaceId, remotes),
      this.views.reasons(
        rows.map((r) => r.id),
        viewer,
      ),
      this.views.requests(rows.map((r) => r.id)),
    ]);
    const person = (id: string | null): PersonRef | null => {
      const m = memberRows.find((m) => m.id === id);
      return m ? { id: m.id, name: m.name } : null;
    };
    const openings = new Map<string, [number, number][]>();
    const first = new Date(Math.min(...waiting.map((w) => w.since.getTime())));
    const waited = (numberId: string | null, since: Date) => {
      const n = numberRows.find((n) => n.id === numberId);
      const key = n?.id ?? '';
      if (!openings.has(key))
        openings.set(key, openRanges(n?.businessHours ?? null, n?.timezone ?? scope.timezone, first, now));
      const ms = openings
        .get(key)!
        .reduce((sum, [a, b]) => sum + Math.max(0, b - Math.max(a, since.getTime())), 0);
      return Math.round(ms / 1000);
    };
    const byRemote = new Map<string, typeof rows>(remotes.map((r) => [r, []]));
    for (const row of rows) byRemote.get(row.remote)!.push(row);
    return waiting.flatMap(({ remote, since }) => {
      // Most recent first.
      const theirs = byRemote.get(remote) ?? [];
      const unanswered = theirs.filter((c) => c.missed);
      const last = unanswered[0];
      if (!last) return [];
      const number = numberRows.find((n) => n.id === last.numberId);
      const contact = contactRows.find((c) => c.id === theirs.find((t) => t.contactId)?.contactId);
      const taker = unanswered.find((c) => c.assigneeId)?.assigneeId;
      const why = latest(theirs.map((c) => reasons.get(c.id)));
      return {
        remote,
        contact: contact
          ? { id: contact.id, name: contactName(contact, remote), company: contact.company }
          : null,
        callId: last.id,
        attempts: unanswered.length,
        since: since.toISOString(),
        waitingSec: waited(last.numberId, since),
        number: number ? { id: number.id, label: number.label } : null,
        tried: theirs
          .filter((c) => c.direction === 'outbound')
          .map((c) => ({
            by: person(c.agentId),
            at: new Date(c.startedAt).toISOString(),
            talkSec: c.talkSec,
          }))
          .reverse(),
        // Somebody who left will not call back: anybody can take it.
        assignee: memberRows.some((m) => m.id === taker && !m.removedAt) ? person(taker!) : null,
        why: why?.text ?? null,
        whyKind: why?.kind ?? null,
        request: theirs.map((c) => requests.get(c.id)).find((r) => r?.note || r?.danger) ?? null,
        doNotCall: blocked.has(remote),
      };
    });
  }

  /** An agent sees what they promised, and what the voicemails ask for. Supervisors see everybody's promises. */
  private async promises(scope: Scope, viewer: Viewer): Promise<CallbacksView['promises']> {
    const { rows } = await this.db.execute<{
      callId: string;
      remote: string;
      firstName: string | null;
      lastName: string | null;
      company: string | null;
      text: string;
      due: string | null;
      agentId: string | null;
      agent: string | null;
    }>(sql`
      select c.id as "callId", c.remote, p.first_name as "firstName", p.last_name as "lastName", p.company,
        x.next_step as text, ${dueDay}::text as due, m.id as "agentId", u.name as agent
      from ${source('promises', scope, { from: scope.now, upTo: scope.now })}
      join calls c on c.id = x.id
      left join contacts p on p.id = c.contact_id
      left join members m on m.id = coalesce(c.agent_id, c.assignee_id)
      left join "user" u on u.id = m.user_id
      where (x.next_step_due is not null
          or c.started_at >= ${scope.now}::timestamptz - make_interval(days => ${LOOKBACK_DAYS}::int))
        and ${atLeast(viewer.role, 'supervisor') ? sql`true` : this.views.heardBy(viewer.memberId)}
      order by x.next_step_due nulls last, c.started_at limit 200`);
    return rows.map((r) => ({
      callId: r.callId,
      remote: r.remote,
      who: r.firstName === null ? r.remote : contactName(r as NameParts, r.remote),
      text: r.text,
      due: r.due,
      agent: r.agentId && r.agent ? { id: r.agentId, name: r.agent } : null,
    }));
  }

  /** All that this person left unanswered moves together, hang-ups included. */
  async update(
    ctx: Context,
    input: { remote: string; assigneeId?: string | null; done?: true },
  ): Promise<{ calls: string[] }> {
    const { remote, assigneeId, done } = input;
    if (assigneeId) await this.directory.assertMembers(ctx.workspaceId, [assigneeId]);
    if (assigneeId === undefined && !done) return { calls: [] };
    // Withheld numbers are not one person: they are filed one call at a time.
    if (!remote.startsWith('+')) throw new NotFoundException('This person is not waiting');
    const changed = await this.db
      .update(calls)
      .set({ assigneeId, archivedAt: done ? new Date() : undefined })
      .where(
        and(
          eq(calls.workspaceId, ctx.workspaceId),
          eq(calls.remote, remote),
          eq(calls.status, 'ended'),
          eq(calls.direction, 'inbound'),
          inArray(calls.outcome, ['missed', 'voicemail']),
          isNull(calls.archivedAt),
        ),
      )
      .returning({ id: calls.id });
    // Two people can press "done" at the same time: the second one is right too.
    if (!changed.length && !done) throw new NotFoundException('This person is not waiting');
    this.realtime.changed(ctx.workspaceId, 'calls');
    return { calls: changed.map((c) => c.id) };
  }
}

type NameParts = { firstName: string; lastName: string; company: string };
const ids = (list: (string | null)[]) => [...new Set(list)].filter((id): id is string => !!id);
