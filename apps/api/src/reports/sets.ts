import { BadRequestException } from '@nestjs/common';
import type { CallSet, CallSetInput, WeekInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { eq, type SQL, sql } from 'drizzle-orm';

/** Nobody is described by a figure that covers fewer people or fewer calls than this. See docs/decisions/0009. */
export const ENOUGH = { people: 4, calls: 20 };
/** How far back an unanswered call can still be waiting for its answer. */
export const LOOKBACK_DAYS = 30;

export interface Week {
  /** Such as 2026-W51. */
  week: string;
  /** Its Monday, such as 2026-12-14. */
  monday: string;
  from: Date;
  to: Date;
  /** The end, or the present moment of that week when the last week is running: comparisons are then fair. */
  upTo: Date;
}
export interface Scope {
  workspaceId: string;
  timezone: string;
  conversationSec: number;
  now: Date;
  teamId?: string;
  numberId?: string;
}
export type Period = Pick<Week, 'from' | 'upTo'>;

const LABEL = 'IYYY-"W"IW';

/** The week asked for, then the `count - 1` weeks before it. */
export async function readWeeks(
  db: Db,
  workspaceId: string,
  input: WeekInput,
  now: Date,
  count = 1,
): Promise<{ scope: Scope; running: boolean; weeks: Week[] }> {
  const { workspaces } = schema;
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  const { timezone, conversationSec } = workspace!;
  const { rows } = await db.execute<{
    week: string;
    monday: string;
    from: string;
    to: string;
    upTo: string;
    running: boolean;
  }>(sql`
    with clock as (select ${now}::timestamptz at time zone ${timezone}::text as local),
    last as (
      select local, coalesce(to_date(${input.week ?? null}::text, ${LABEL}::text), date_trunc('week', local))::timestamp as monday
      from clock
    )
    select to_char(monday - k * interval '7 days', ${LABEL}::text) as week,
      to_char(monday - k * interval '7 days', 'YYYY-MM-DD') as monday,
      (monday - k * interval '7 days') at time zone ${timezone} as "from",
      (monday - k * interval '7 days' + interval '7 days') at time zone ${timezone} as "to",
      (least(local, monday + interval '7 days') - k * interval '7 days') at time zone ${timezone} as "upTo",
      local < monday + interval '7 days' as running
    from last, generate_series(0, ${count - 1}::int) k order by k`);
  const weeks = rows.map((r) => ({
    week: r.week,
    monday: r.monday,
    from: new Date(r.from),
    to: new Date(r.to),
    upTo: new Date(r.upTo),
  }));
  // Most years have no week 53.
  if (input.week && weeks[0]!.week !== input.week) throw new BadRequestException('This week does not exist');
  if (weeks[0]!.from > now) throw new BadRequestException('This week has not started');
  const { teamId, numberId } = input;
  return {
    scope: { workspaceId, timezone, conversationSec, now, teamId, numberId },
    running: rows[0]!.running,
    weeks,
  };
}

// --- What a call is. `c` is a row of `calls` -------------------------------------------------------

/** A caller who leaves in under 5 seconds dialled a wrong number: nobody missed that call. */
export const missed = sql`(c.direction = 'inbound' and c.outcome in ('missed', 'voicemail') and not coalesce(
  c.outcome = 'missed' and c.missed_reason = 'abandoned' and c.ended_at - c.started_at < interval '5 s', false))`;
const talked = (s: Scope) =>
  sql`(c.outcome = 'answered' and c.ended_at - c.answered_at >= make_interval(secs => ${s.conversationSec}::int))`;
/** We spoke with this person. A short outgoing call may have reached a voicemail box: that is only an attempt. */
export const reached = (s: Scope) =>
  sql`(c.outcome = 'answered' and (c.direction = 'inbound' or c.ended_at - c.answered_at >= make_interval(secs => ${s.conversationSec}::int)))`;
/** A withheld number, or an internal one, cannot be called back. +266696687 spells "anonymous" on a keypad. */
export const callable = sql`(c.remote like '+%' and c.remote <> '+266696687')`;
export const ended = (s: Scope) => sql`c.workspace_id = ${s.workspaceId} and c.status = 'ended'`;
/** The day of a promise, kept as noon UTC of that day. */
export const dueDay = sql`(x.next_step_due at time zone 'UTC')::date`;
/** Days as seen on a calendar of the organization. */
export const localDay = (s: Scope, at: SQL) => sql`(${at} at time zone ${s.timezone}::text)::date`;

const peopleOf = (teamId: string) =>
  sql`(select member_id from team_members where team_id = ${teamId}::uuid)`;

/**
 * A team owns the calls its members took, even if they handed them over: see `holders`. A call that nobody took
 * belongs to the team chosen in the menu, or else to those that the number rings.
 */
function inScope({ teamId, numberId }: Scope): SQL {
  const parts = [sql`true`];
  if (numberId) parts.push(sql`c.number_id = ${numberId}::uuid`);
  if (teamId) {
    const people = peopleOf(teamId);
    parts.push(sql`case
      when c.agent_id is not null then c.agent_id in ${people} or exists (
        select 1 from call_transfers t where t.call_id = c.id and t.status = 'completed' and t.from_id in ${people})
      when c.queue_team_id is not null then c.queue_team_id = ${teamId}::uuid
      else c.number_id in (select number_id from number_assignees where team_id = ${teamId}::uuid or member_id in ${people})
    end`);
  }
  return sql.join(parts, sql` and `);
}

/** Everybody who held the line, not only the last one: a call handed over counts for both. */
export const holders = (s: Scope, { from, upTo }: Period) => sql`
  select c.id, c.agent_id as member_id from calls c
  where ${ended(s)} and c.started_at >= ${from} and c.started_at < ${upTo} and c.agent_id is not null
  union
  select c.id, t.from_id from calls c join call_transfers t on t.call_id = c.id and t.status = 'completed'
  where ${ended(s)} and c.started_at >= ${from} and c.started_at < ${upTo}`;

// --- Where the sets are taken from. Each source gives one row per thing counted: `id` is the call to open ----

const oneByCall = (s: Scope, { from, upTo }: Period) => sql`
  select c.id, c.started_at, c.answered_at, c.ended_at, c.direction, c.outcome, c.missed_reason, ${missed} as missed, ${talked(s)} as talked,
    c.on_hold_ms, c.left_on_hold, ${callable} as callable
  from calls c
  where ${ended(s)} and c.started_at >= ${from} and c.started_at < ${upTo} and ${inScope(s)}`;

/**
 * One row per person we missed. From their first unanswered call until somebody speaks with them, all their calls are
 * one story. `state` says how it ended, as we know it now. A person with two stories counts once, with the last one.
 */
const oneByMissedPerson = (s: Scope, { from, upTo }: Period) => sql`
  select distinct on (e.remote) e.remote, e.id, e.started_at,
    case when ${localDay(s, sql`e.reached_at`)} = ${localDay(s, sql`e.started_at`)} then 'same_day'
      when e.reached_at is not null then 'later'
      when e.tried_at > e.started_at then 'tried'
      else 'untried' end as state
  from (
    select remote, story, min(started_at) filter (where missed) as started_at,
      (array_agg(id order by started_at, id) filter (where missed))[1] as id,
      max(started_at) filter (where direction = 'outbound' and not reached) as tried_at,
      lead(min(started_at) filter (where reached)) over (partition by remote order by story) as reached_at
    from (
      select *, count(*) filter (where reached) over (partition by remote order by started_at, id) as story
      from (
        select c.id, c.remote, c.direction, c.started_at, ${missed} as missed, ${reached(s)} as reached,
          bool_or(${missed}) over (partition by c.remote) as concerned
        from calls c
        where ${ended(s)} and ${callable} and c.started_at < ${s.now}
          and c.started_at >= ${from}::timestamptz - make_interval(days => ${LOOKBACK_DAYS}::int)
      ) c where concerned
    ) c group by remote, story
  ) e join calls c on c.id = e.id
  where e.started_at >= ${from} and e.started_at < ${upTo} and ${inScope(s)}
  order by e.remote, e.started_at desc`;

/** One row per person we dialled, each week or over the whole period: the last conversation, else the last attempt. */
export const oneByDialledPerson = (s: Scope, { from, upTo }: Period, eachWeek = false) => sql`
  select distinct on (week, remote) * from (
    select c.id, c.remote, c.started_at, ${talked(s)} as talked,
      ${eachWeek ? sql`date_trunc('week', c.started_at at time zone ${s.timezone}::text)::date` : sql`null::date`} as week
    from calls c
    where ${ended(s)} and c.direction = 'outbound' and c.started_at >= ${from} and c.started_at < ${upTo} and ${inScope(s)}
  ) c order by week, remote, talked desc, started_at desc`;

/** Conversations with a summary. A correction by a person has replaced what the model said. */
export const oneByAnalysis = (s: Scope, { from, upTo }: Period) => sql`
  select c.id, c.started_at, c.agent_id, i.topic_id, i.next_step_due, i.sentiment
  from calls c join call_insights i on i.call_id = c.id and i.status = 'done'
  where ${ended(s)} and ${talked(s)} and c.started_at >= ${from} and c.started_at < ${upTo} and ${inScope(s)}`;

/** Whatever we still owe today, however old the call. The week does not matter here. */
const oneByPromise = (s: Scope) => sql`
  select c.id, c.started_at, i.next_step, i.next_step_due
  from calls c join call_insights i on i.call_id = c.id
  where ${ended(s)} and i.workspace_id = ${s.workspaceId} and i.next_step is not null and i.next_step_done_at is null`;

const SOURCES = {
  calls: oneByCall,
  missed: oneByMissedPerson,
  dialled: (s: Scope, p: Period) => oneByDialledPerson(s, p),
  analyses: oneByAnalysis,
  promises: oneByPromise,
};

interface Definition {
  from: keyof typeof SOURCES;
  /** `x` is a row of the source. */
  where: (s: Scope, input: Partial<CallSetInput>) => SQL;
  /** Calls that somebody took can be read by person. Never what a model found: it would grade people. */
  byPerson?: true;
  byHour?: true;
  /** `whole`: neither by team nor by number. Two cuts that differ by one person would describe that person. */
  model?: 'cut' | 'whole';
}

/** The only place that says what belongs to a set. Figures count it, lists read it. */
export const SETS: Record<CallSet, Definition> = {
  'missed.same_day': { from: 'missed', where: () => sql`x.state = 'same_day'`, byHour: true },
  'missed.later': { from: 'missed', where: () => sql`x.state = 'later'`, byHour: true },
  'missed.tried': { from: 'missed', where: () => sql`x.state = 'tried'`, byHour: true },
  'missed.untried': { from: 'missed', where: () => sql`x.state = 'untried'`, byHour: true },
  'missed.requests': {
    from: 'calls',
    where: () =>
      sql`x.missed and exists (select 1 from call_requests q where q.call_id = x.id and q.note is not null)`,
    byHour: true,
  },
  'missed.hidden': { from: 'calls', where: () => sql`x.missed and not x.callable`, byHour: true },
  'open.answered': {
    from: 'calls',
    where: () => sql`x.direction = 'inbound' and x.outcome = 'answered'`,
    byPerson: true,
    byHour: true,
  },
  // The engine wrote why the call was missed when it happened. Opening hours may have changed since.
  'open.missed': {
    from: 'calls',
    where: () => sql`x.missed and x.missed_reason is distinct from 'out_of_hours'`,
    byHour: true,
  },
  conversations: { from: 'calls', where: () => sql`x.talked`, byPerson: true, byHour: true },
  'hold.left': { from: 'calls', where: () => sql`x.left_on_hold`, byPerson: true },
  // Answered or missed, open or closed. Wrong numbers are neither: the headline can say "no calls" beside a 0.
  'calls.received': {
    from: 'calls',
    where: () => sql`(x.missed or x.direction = 'inbound' and x.outcome = 'answered')`,
  },
  'calls.placed': { from: 'calls', where: () => sql`x.direction = 'outbound'`, byPerson: true },
  'reach.dialled': { from: 'dialled', where: () => sql`true` },
  'reach.reached': { from: 'dialled', where: () => sql`x.talked` },
  'reach.never': { from: 'dialled', where: () => sql`not x.talked` },
  topic: {
    from: 'analyses',
    where: (_, { topicId }) => sql`x.topic_id is not distinct from ${topicId ?? null}::uuid`,
    model: 'cut',
  },
  'next_step.dated': { from: 'analyses', where: () => sql`x.next_step_due is not null`, model: 'whole' },
  'next_step.none': { from: 'analyses', where: () => sql`x.next_step_due is null`, model: 'whole' },
  'promises.late': {
    from: 'promises',
    where: (s) => sql`${dueDay} < ${localDay(s, sql`${s.now}::timestamptz`)}`,
    model: 'whole',
  },
};

export const source = (from: keyof typeof SOURCES, s: Scope, p: Period) => sql`(${SOURCES[from](s, p)}) x`;
/** `count(*)` of a set, to select from its source. */
export const size = (set: CallSet, s: Scope, input: Partial<CallSetInput> = {}) =>
  sql`(count(*) filter (where ${SETS[set].where(s, input)}))::int`;

/** The calls of a set, as a subquery of ids. */
export function idsOf(s: Scope, period: Period, input: CallSetInput): SQL {
  const { from, where, byHour, byPerson, model } = SETS[input.set];
  const refuse = (what: string) => {
    throw new BadRequestException(`This list cannot be cut by ${what}`);
  };
  if (!byHour && (input.weekday || input.hour !== undefined)) refuse('hour');
  if (!byPerson && input.memberId) refuse('person');
  if (model === 'whole' && (s.teamId || s.numberId)) refuse('team or number');
  if (input.set !== 'topic' && input.topicId) refuse('topic');

  const parts = [where(s, input)];
  const local = sql`(x.started_at at time zone ${s.timezone}::text)`;
  if (input.weekday) parts.push(sql`extract(isodow from ${local}) = ${input.weekday}::int`);
  if (input.hour !== undefined) parts.push(sql`extract(hour from ${local}) = ${input.hour}::int`);
  if (input.memberId)
    parts.push(
      sql`x.id in (select h.id from (${holders(s, period)}) h where h.member_id = ${input.memberId}::uuid)`,
    );
  return sql`select x.id from ${source(from, s, period)} where ${sql.join(parts, sql` and `)}`;
}

/**
 * Whether there are enough conversations and people behind what a model found. The people of a team are its members
 * only: colleagues who received its calls would hide how small it is.
 */
export async function enough(db: Db, s: Scope, period: Period): Promise<boolean> {
  const counted = s.teamId ? sql`x.agent_id in ${peopleOf(s.teamId)}` : sql`true`;
  const { rows } = await db.execute<{ calls: number; people: number }>(
    sql`select count(*)::int as calls, (count(distinct x.agent_id) filter (where ${counted}))::int as people
      from ${source('analyses', s, period)}`,
  );
  return rows[0]!.calls >= ENOUGH.calls && rows[0]!.people >= ENOUGH.people;
}
