import { Controller, Get, Inject, Query } from '@nestjs/common';
import type { AnalyticsView } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, gte, lt, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';

const { calls, members, user, workspaces } = schema;
const query = z.object({ days: z.coerce.number().int().min(1).max(365).default(7) });

const inbound = sql`${calls.direction} = 'inbound'`;
const outbound = sql`${calls.direction} = 'outbound'`;
const missed = sql`${inbound} and ${calls.outcome} in ('missed', 'voicemail')`;
const answeredInbound = sql`${inbound} and ${calls.outcome} = 'answered'`;
const count = (where: SQL) => sql<number>`count(*) filter (where ${where})::int`;
const talk = sql`extract(epoch from ${calls.endedAt} - ${calls.answeredAt})`;
const wait = sql`extract(epoch from ${calls.answeredAt} - ${calls.startedAt})`;

@Controller('api/analytics')
@SupervisorOnly()
export class AnalyticsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Figures for the last N days, today included, in the workspace's timezone. */
  @Get()
  async overview(
    @Ctx() ctx: Context,
    @Query(valid(query)) { days }: z.infer<typeof query>,
  ): Promise<AnalyticsView> {
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    const tz = workspace!.timezone;
    const midnight = (daysAgo: number) =>
      sql`(date_trunc('day', now() at time zone ${tz}) - make_interval(days => ${daysAgo}::int)) at time zone ${tz}`;
    const ended = and(eq(calls.workspaceId, ctx.workspaceId), eq(calls.status, 'ended'));
    const current = and(ended, gte(calls.startedAt, midnight(days - 1)));
    const before = and(
      ended,
      gte(calls.startedAt, midnight(2 * days - 1)),
      lt(calls.startedAt, midnight(days - 1)),
    );
    const local = sql`(${calls.startedAt} at time zone ${tz})`;
    const totals = {
      inbound: count(inbound),
      outbound: count(outbound),
      missed: count(missed),
      answerRate: sql<number | null>`(${count(answeredInbound)}::float / nullif(${count(inbound)}, 0))`,
    };

    const [dayRows, [now], [previous], agents, hours] = await Promise.all([
      this.db.execute<{ date: string; inbound: number; outbound: number; missed: number }>(sql`
        select to_char(d, 'YYYY-MM-DD') as date,
          count(${calls.id}) filter (where ${inbound})::int as inbound,
          count(${calls.id}) filter (where ${outbound})::int as outbound,
          count(${calls.id}) filter (where ${missed})::int as missed
        from generate_series(
          date_trunc('day', now() at time zone ${tz}) - make_interval(days => ${days - 1}::int),
          date_trunc('day', now() at time zone ${tz}),
          interval '1 day'
        ) d
        left join ${calls} on date_trunc('day', ${local}) = d and ${ended}
        group by d order by d`),
      this.db
        .select({
          ...totals,
          voicemails: count(sql`${calls.outcome} = 'voicemail'`),
          avgWaitSec: sql<number | null>`avg(${wait}) filter (where ${answeredInbound})::float`,
          avgTalkSec: sql<number | null>`avg(${talk}) filter (where ${calls.outcome} = 'answered')::float`,
        })
        .from(calls)
        .where(current),
      this.db.select(totals).from(calls).where(before),
      this.db
        .select({
          id: members.id,
          name: user.name,
          inbound: count(answeredInbound),
          outbound: count(outbound),
          talkSec: sql<number>`coalesce(sum(${talk}), 0)::int`,
        })
        .from(calls)
        .innerJoin(members, eq(members.id, calls.agentId))
        .innerJoin(user, eq(user.id, members.userId))
        .where(current)
        .groupBy(members.id, user.name)
        .orderBy(sql`count(*) desc`),
      this.db
        .select({
          weekday: sql<number>`extract(isodow from ${local})::int`,
          hour: sql<number>`extract(hour from ${local})::int`,
          inbound: count(inbound),
        })
        .from(calls)
        .where(current)
        .groupBy(sql`1`, sql`2`),
    ]);
    return { days: dayRows.rows, totals: now!, previous: previous!, agents, hours };
  }
}
