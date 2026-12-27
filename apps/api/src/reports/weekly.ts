import { Inject, Injectable } from '@nestjs/common';
import {
  type Evidence,
  type InsightContent,
  type MissedPerson,
  openRanges,
  type WeekInput,
  type WeeklyReport,
  wallClock,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { contactName, type Viewer } from '../calls/views.js';
import { DB } from '../common/infra.module.js';
import { Callbacks } from './callbacks.js';
import {
  dueDay,
  enough,
  holders,
  localDay,
  oneByDialledPerson,
  readWeeks,
  type Scope,
  SETS,
  size,
  source,
  type Week,
} from './sets.js';

const { members, numberAssignees, numbers, teamMembers, user } = schema;
/** Weeks drawn in the charts, and in the weekday by hour grid. */
const TREND = 12;
const GRID = 4;

/** The page a manager opens on Monday morning. Every figure is the size of a set: see sets.ts. */
@Injectable()
export class Weekly {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly callbacks: Callbacks,
  ) {}

  async report(
    ctx: Viewer & { workspaceId: string },
    input: WeekInput,
    now = new Date(),
  ): Promise<WeeklyReport> {
    const { scope, running, weeks } = await readWeeks(this.db, ctx.workspaceId, input, now, TREND);
    const [week, before] = [weeks[0]!, weeks[1]!];
    const trend = { from: weeks[TREND - 1]!.from, upTo: week.upTo };
    const month = { from: weeks[GRID - 1]!.from, upTo: week.upTo };
    const local = sql`(x.started_at at time zone ${scope.timezone}::text)`;
    const waiting = this.callbacks.people(scope, ctx);
    const [volume, lost, owed, open, grid, reach, found, people, toHear] = await Promise.all([
      this.volume(scope, week, before),
      this.lost(scope, ctx, week, before),
      waiting,
      this.rows<{ monday: string; answered: number; missed: number }>(sql`
        select to_char(date_trunc('week', ${local}), 'YYYY-MM-DD') as monday,
          ${size('open.answered', scope)} as answered, ${size('open.missed', scope)} as missed
        from ${source('calls', scope, trend)} group by 1`),
      this.rows<{ weekday: number; hour: number; missed: number; answered: number }>(sql`
        select extract(isodow from ${local})::int as weekday, extract(hour from ${local})::int as hour,
          ${size('open.missed', scope)} as missed, ${size('open.answered', scope)} as answered
        from ${source('calls', scope, month)} group by 1, 2 order by 1, 2`),
      this.rows<{ monday: string; reached: number; never: number }>(sql`
        select x.week::text as monday, ${size('reach.reached', scope)} as reached, ${size('reach.never', scope)} as never
        from (${oneByDialledPerson(scope, trend, true)}) x group by 1`),
      this.found(scope, week, before),
      this.people(scope, waiting, weeks),
      this.toHear(scope, ctx, week),
    ]);
    const cells = grid
      .map(({ weekday, hour, missed, answered }) => ({ weekday, hour, missed, calls: missed + answered }))
      .filter((c) => c.calls);
    const reachOf = weeks.map((w) => {
      const row = reach.find((r) => r.monday === w.monday);
      const reached = row?.reached ?? 0;
      return { week: w.week, dialled: reached + (row?.never ?? 0), reached };
    });
    const usual = reachOf.slice(1, 5).filter((w) => w.dialled);
    return {
      week: week.week,
      from: week.from.toISOString(),
      to: week.to.toISOString(),
      running,
      conversationSec: scope.conversationSec,
      volume,
      lost: { ...lost, toCallBack: owed.length, unowned: owed.filter((p) => !p.assignee).length },
      answered: {
        weeks: weeks.toReversed().map((w) => {
          const row = open.find((r) => r.monday === w.monday);
          return { week: w.week, answered: row?.answered ?? 0, missed: row?.missed ?? 0 };
        }),
        grid: cells,
        openHours: await this.openHours(scope, week, cells),
      },
      reach: {
        weeks: reachOf.toReversed(),
        usual: usual.length
          ? { dialled: median(usual.map((w) => w.dialled))!, reached: median(usual.map((w) => w.reached))! }
          : null,
      },
      ...found,
      people,
      toHear,
    };
  }

  /** What anybody asks first: how many calls, how long people wait, how long we talk. */
  private async volume(scope: Scope, week: Week, before: Week): Promise<WeeklyReport['volume']> {
    const held = sql`${SETS.conversations.where(scope, {})} and x.on_hold_ms > 0`;
    const measure = async (period: Week) => {
      const [row] = await this.rows<{
        received: number;
        placed: number;
        waitSec: number | null;
        talkSec: number | null;
        onHoldSec: number | null;
        onHold: number;
        leftOnHold: number;
      }>(sql`
        select ${size('calls.received', scope)} as received, ${size('calls.placed', scope)} as placed,
          round(avg(extract(epoch from x.answered_at - x.started_at))
            filter (where ${SETS['open.answered'].where(scope, {})}))::int as "waitSec",
          round(avg(extract(epoch from x.ended_at - x.answered_at))
            filter (where ${SETS.conversations.where(scope, {})}))::int as "talkSec",
          round(avg(x.on_hold_ms) filter (where ${held}) / 1000)::int as "onHoldSec",
          (count(*) filter (where ${held}))::int as "onHold",
          ${size('hold.left', scope)} as "leftOnHold"
        from ${source('calls', scope, period)}`);
      return row!;
    };
    const [now, earlier] = await Promise.all([measure(week), measure(before)]);
    const both = <K extends keyof typeof now>(key: K) => ({ value: now[key], previous: earlier[key] });
    return {
      received: both('received'),
      placed: both('placed'),
      waitSec: both('waitSec'),
      talkSec: both('talkSec'),
      onHoldSec: both('onHoldSec'),
      onHold: both('onHold'),
      leftOnHold: both('leftOnHold'),
    };
  }

  private async lost(
    scope: Scope,
    viewer: Viewer,
    week: Week,
    before: Week,
  ): Promise<Omit<WeeklyReport['lost'], 'toCallBack' | 'unowned'>> {
    const [[now], [previous], [calls], oldest] = await Promise.all([
      this.rows<{ sameDay: number; later: number; tried: number; untried: number }>(sql`
        select ${size('missed.same_day', scope)} as "sameDay", ${size('missed.later', scope)} as later,
          ${size('missed.tried', scope)} as tried, ${size('missed.untried', scope)} as untried
        from ${source('missed', scope, week)}`),
      this.rows<{ people: number }>(
        sql`select count(*)::int as people from ${source('missed', scope, before)}`,
      ),
      this.rows<{ hidden: number; requests: number }>(sql`
        select ${size('missed.hidden', scope)} as hidden, ${size('missed.requests', scope)} as requests
        from ${source('calls', scope, week)}`),
      this.rows<{ remote: string; since: string }>(sql`
        select x.remote, x.started_at as since from ${source('missed', scope, week)}
        where ${SETS['missed.untried'].where(scope, {})} order by x.started_at limit 10`),
    ]);
    const { sameDay, later, tried, untried } = now!;
    return {
      people: { value: sameDay + later + tried + untried, previous: previous!.people },
      sameDay,
      later,
      tried,
      untried,
      ...calls!,
      oldest: await this.callbacks.describe(
        scope,
        viewer,
        oldest.map((o) => ({ remote: o.remote, since: new Date(o.since) })),
      ),
    };
  }

  /** What a model found in the conversations. For the team only, and only when there are enough of them. */
  private async found(
    scope: Scope,
    week: Week,
    before: Week,
  ): Promise<Pick<WeeklyReport, 'topics' | 'nextSteps' | 'sentiment'>> {
    const none = { topics: null, nextSteps: null, sentiment: null };
    if (!(await enough(this.db, scope, week))) return none;
    const byTopic = (period: Week) =>
      this.rows<{
        id: string | null;
        name: string | null;
        calls: number;
        dated: number;
        positive: number;
        neutral: number;
        negative: number;
        unclear: number;
      }>(sql`
        select x.topic_id as id, max(t.name) as name, count(*)::int as calls, ${size('next_step.dated', scope)} as dated,
          (count(*) filter (where x.sentiment = 'positive'))::int as positive,
          (count(*) filter (where x.sentiment = 'neutral'))::int as neutral,
          (count(*) filter (where x.sentiment = 'negative'))::int as negative,
          (count(*) filter (where x.sentiment = 'unclear'))::int as unclear
        from ${source('analyses', scope, period)} left join topics t on t.id = x.topic_id group by x.topic_id`);
    const [rows, comparable, earlier, [total], quotes, late, [lateSize]] = await Promise.all([
      byTopic(week),
      enough(this.db, scope, before),
      byTopic(before),
      this.rows<{ calls: number }>(
        sql`select ${size('conversations', scope)} as calls from ${source('calls', scope, week)}`,
      ),
      this.quotes(scope, week),
      this.rows<
        { callId: string; remote: string; text: string; due: string } & Record<string, string | null>
      >(sql`
        select x.id as "callId", c.remote, p.first_name as "firstName", p.last_name as "lastName", p.company,
          x.next_step as text, ${dueDay}::text as due
        from ${source('promises', scope, week)} join calls c on c.id = x.id left join contacts p on p.id = c.contact_id
        where ${SETS['promises.late'].where(scope, {})} order by x.next_step_due, x.started_at limit 20`),
      this.rows<{ calls: number }>(
        sql`select ${size('promises.late', scope)} as calls from ${source('promises', scope, week)}`,
      ),
    ]);
    const sum = (
      list: typeof rows,
      key: 'calls' | 'dated' | 'positive' | 'neutral' | 'negative' | 'unclear',
    ) => list.reduce((n, r) => n + r[key], 0);
    const analysed = sum(rows, 'calls');
    const missing = earlier.filter((e) => !rows.some((r) => r.id === e.id)).map((e) => ({ ...e, calls: 0 }));
    const tones = {
      positive: sum(rows, 'positive'),
      neutral: sum(rows, 'neutral'),
      negative: sum(rows, 'negative'),
      unclear: sum(rows, 'unclear'),
    };
    const whole = !scope.teamId && !scope.numberId;
    return {
      topics: {
        analysed,
        conversations: total!.calls,
        items: [...rows, ...(comparable ? missing : [])]
          .map((r) => ({
            id: r.id,
            name: r.name ?? '',
            value: r.calls,
            previous: comparable ? (earlier.find((e) => e.id === r.id)?.calls ?? 0) : null,
            quotes: quotes.get(r.id) ?? [],
          }))
          .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
      },
      nextSteps: whole
        ? {
            analysed,
            dated: {
              value: sum(rows, 'dated'),
              previous: comparable ? { value: sum(earlier, 'dated'), analysed: sum(earlier, 'calls') } : null,
            },
            lateCount: lateSize!.calls,
            late: late.map(({ callId, remote, text, due, ...name }) => ({
              callId,
              who: who(name, remote),
              text,
              due,
            })),
          }
        : null,
      sentiment: whole && Object.values(tones).some(Boolean) ? tones : null,
    };
  }

  /** The exact words of customers, three for each topic, from the latest calls. */
  private async quotes(scope: Scope, week: Week) {
    const rows = await this.rows<{ callId: string; topicId: string | null; content: InsightContent }>(sql`
      select a.id as "callId", a.topic_id as "topicId", i.content
      from (
        select x.id, x.topic_id, row_number() over (partition by x.topic_id order by x.started_at desc) as place
        from ${source('analyses', scope, week)}
      ) a join call_insights i on i.call_id = a.id where a.place <= 8 and i.content is not null order by a.place`);
    const quotes = new Map<
      string | null,
      { text: string; callId: string; recordingId: string; atMs: number }[]
    >();
    for (const { callId, topicId, content } of rows) {
      const list = quotes.get(topicId) ?? [];
      quotes.set(topicId, list);
      const said = [
        ...(content.questions ?? []).map((q) => q.evidence),
        ...(content.objections ?? []).map((o) => o.evidence),
        content.outcome?.evidence,
      ].find((e): e is Evidence => e?.voice === 'them');
      if (said && list.length < 3)
        list.push({ text: said.quote, callId, recordingId: said.recordingId, atMs: said.atMs });
    }
    return quotes;
  }

  private async people(
    scope: Scope,
    toCallBack: Promise<MissedPerson[]>,
    weeks: Week[],
  ): Promise<WeeklyReport['people']> {
    const { workspaceId, teamId } = scope;
    const team = this.db
      .select({ id: teamMembers.memberId })
      .from(teamMembers)
      .where(eq(teamMembers.teamId, teamId ?? sql`null`));
    const [staff, waiting, volumes, ...counts] = await Promise.all([
      this.db
        .select({
          id: members.id,
          name: user.name,
          joinedAt: members.createdAt,
          removedAt: members.removedAt,
        })
        .from(members)
        .innerJoin(user, eq(user.id, members.userId))
        .where(and(eq(members.workspaceId, workspaceId), teamId ? inArray(members.id, team) : undefined)),
      toCallBack,
      // The same sets as the lists: a call handed over counts for both.
      this.rows<{ id: string; received: number; placed: number; talkSec: number; onHoldSec: number }>(sql`
        select h.member_id as id, ${size('open.answered', scope)} as received, ${size('calls.placed', scope)} as placed,
          coalesce(round(sum(extract(epoch from x.ended_at - x.answered_at))), 0)::int as "talkSec",
          coalesce(round(sum(x.on_hold_ms) / 1000.0), 0)::int as "onHoldSec"
        from ${source('calls', scope, weeks[0]!)} join (${holders(scope, weeks[0]!)}) h on h.id = x.id
        group by 1`),
      ...weeks.slice(0, 5).map((w) =>
        this.rows<{ id: string; calls: number }>(sql`
          select h.member_id as id, count(*)::int as calls from (${holders(scope, w)}) h
          where h.id in (select x.id from ${source('calls', scope, w)} where ${SETS.conversations.where(scope, {})})
          group by 1`),
      ),
    ]);
    const count = (week: number, id: string) => counts[week]!.find((r) => r.id === id)?.calls ?? 0;
    return staff
      .map(({ id, name, joinedAt, removedAt }) => {
        const volume = volumes.find((v) => v.id === id);
        const past = [1, 2, 3, 4].filter((k) => weeks[k]!.from >= joinedAt || count(k, id));
        return {
          row: {
            id,
            name,
            received: volume?.received ?? 0,
            placed: volume?.placed ?? 0,
            talkSec: volume?.talkSec ?? 0,
            onHoldSec: volume?.onHoldSec ?? 0,
            conversations: count(0, id),
            usual: median(past.map((k) => count(k, id))),
            owed: waiting.filter((p) => p.assignee?.id === id).length,
          },
          here: !removedAt,
        };
      })
      .filter(
        ({ row, here }) =>
          row.conversations || row.received || row.placed || (here && (row.usual || row.owed)),
      )
      .map(({ row }) => row)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Without the calls of the reader, who cannot review them. The draw depends on the id alone, so the same call stays
   * all week. Today is left out: it is not finished.
   */
  private async toHear(scope: Scope, { memberId }: Viewer, week: Week): Promise<WeeklyReport['toHear']> {
    const day = localDay(scope, sql`x.started_at`);
    const rows = await this.rows<
      {
        callId: string;
        remote: string;
        agent: string | null;
        at: string;
        talkSec: number;
        reviewed: boolean;
      } & Record<string, string | number | boolean | null>
    >(sql`
      select d.id as "callId", c.remote, p.first_name as "firstName", p.last_name as "lastName", p.company,
        u.name as agent, c.started_at as at, round(extract(epoch from c.ended_at - c.answered_at))::int as "talkSec",
        exists (select 1 from call_reviews r where r.call_id = c.id) as reviewed
      from (
        select x.id, row_number() over (partition by ${day} order by md5(x.id::text)) as place
        from ${source('calls', scope, week)}
        where ${SETS.conversations.where(scope, {})} and ${day} < ${localDay(scope, sql`${scope.now}::timestamptz`)}
          and exists (select 1 from recordings r where r.call_id = x.id and r.kind = 'call' and r.status = 'ready')
          and not exists (select 1 from calls own where own.id = x.id and own.agent_id = ${memberId}::uuid)
      ) d join calls c on c.id = d.id
      left join contacts p on p.id = c.contact_id
      left join members m on m.id = c.agent_id left join "user" u on u.id = m.user_id
      where d.place = 1 order by md5(d.id::text) limit 5`);
    return rows
      .map(({ callId, remote, agent, at, talkSec, reviewed, ...name }) => ({
        callId,
        who: who(name, remote),
        agent,
        at: new Date(at).toISOString(),
        talkSec,
        reviewed,
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  /** The part of the week worth drawing: when a number is open, and any hour when calls came in. */
  private async openHours(
    scope: Scope,
    week: Week,
    grid: { weekday: number; hour: number }[],
  ): Promise<WeeklyReport['answered']['openHours']> {
    const { workspaceId, numberId, teamId, timezone } = scope;
    const ofTeam = this.db
      .select({ id: numberAssignees.numberId })
      .from(numberAssignees)
      .leftJoin(teamMembers, eq(teamMembers.memberId, numberAssignees.memberId))
      .where(
        or(eq(numberAssignees.teamId, teamId ?? sql`null`), eq(teamMembers.teamId, teamId ?? sql`null`)),
      );
    const rows = await this.db
      .select({ hours: numbers.businessHours, timezone: numbers.timezone })
      .from(numbers)
      .where(
        and(
          eq(numbers.workspaceId, workspaceId),
          numberId ? eq(numbers.id, numberId) : undefined,
          teamId ? inArray(numbers.id, ofTeam) : undefined,
        ),
      );
    const spans = grid.map((c) => ({ weekday: c.weekday, from: c.hour, to: c.hour + 1 }));
    for (const n of rows) {
      if (!n.hours) continue;
      for (const [open, close] of openRanges(n.hours, n.timezone, week.from, week.to)) {
        const [a, b] = [new Date(wallClock(timezone, open)), new Date(wallClock(timezone, close - 1))];
        const [first, last] = [a.getUTCDay() || 7, b.getUTCDay() || 7];
        if (first === last) spans.push({ weekday: first, from: a.getUTCHours(), to: b.getUTCHours() + 1 });
        else spans.push({ weekday: first, from: 0, to: 24 }, { weekday: last, from: 0, to: 24 });
      }
    }
    if (!spans.length) return { from: 9, to: 18, weekdays: [1, 2, 3, 4, 5] };
    return {
      from: Math.min(...spans.map((s) => s.from)),
      to: Math.max(...spans.map((s) => s.to)),
      weekdays: [...new Set(spans.map((s) => s.weekday))].sort(),
    };
  }

  private async rows<T extends object>(query: SQL): Promise<T[]> {
    return (await this.db.execute(query)).rows as T[];
  }
}

const who = (name: Record<string, unknown>, remote: string) =>
  name.firstName === null
    ? remote
    : contactName(name as { firstName: string; lastName: string; company: string }, remote);

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return Math.round((sorted[Math.floor(middle)]! + sorted[Math.ceil(middle)]!) / 2);
}
