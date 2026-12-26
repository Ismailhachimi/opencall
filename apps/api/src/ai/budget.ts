import { Inject, Injectable } from '@nestjs/common';
import type { AiPurpose, ModelTask } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import type { Route } from './router.js';

const { aiUsage, workspaces } = schema;
const total: SQL<number> = sql`coalesce(sum(${aiUsage.costMicros}), 0)::float8`;
const lock = (tx: Tx, name: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`);

const TASK_OF: Record<AiPurpose, ModelTask> = {
  insight: 'summary',
  answer: 'summary',
  draft: 'summary',
  assistant: 'summary',
  coaching: 'advice',
  speech: 'speech',
  voice: 'voice',
};
/** What is known once the service has answered. */
type Settled = Partial<
  Pick<
    typeof aiUsage.$inferInsert,
    | 'model'
    | 'inputTokens'
    | 'cacheWriteTokens'
    | 'cacheReadTokens'
    | 'outputTokens'
    | 'seconds'
    | 'characters'
  >
>;

/**
 * The money of the month. The worst case is reserved before each request and replaced by the real cost after it:
 * two requests at the same time cannot both take what is left. A reservation that never got an answer stays
 * counted, because the service may have billed it.
 *
 * The keys of the organization and those of the server are counted apart: each payer has a limit.
 */
@Injectable()
export class Budget {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Since the first of the month, in the timezone of the organization. */
  private ofThisMonth(workspaceId: string, paidBy: Route['paidBy']) {
    return and(
      eq(aiUsage.workspaceId, workspaceId),
      eq(aiUsage.paidByServer, paidBy === 'server'),
      sql`${aiUsage.createdAt} >= date_trunc('month', now() at time zone ${workspaces.timezone}) at time zone ${workspaces.timezone}`,
    );
  }

  async spentMicros(workspaceId: string, paidBy: Route['paidBy'], db: Db | Tx = this.db): Promise<number> {
    const byTask = await this.byTask(workspaceId, paidBy, db);
    return Object.values(byTask).reduce((sum, spent) => sum + spent, 0);
  }

  async byTask(
    workspaceId: string,
    paidBy: Route['paidBy'],
    db: Db | Tx = this.db,
  ): Promise<Record<ModelTask, number>> {
    const rows = await db
      .select({ purpose: aiUsage.purpose, spent: total })
      .from(aiUsage)
      .innerJoin(workspaces, eq(workspaces.id, aiUsage.workspaceId))
      .where(this.ofThisMonth(workspaceId, paidBy))
      .groupBy(aiUsage.purpose);
    const out = { speech: 0, summary: 0, advice: 0, voice: 0 };
    for (const { purpose, spent } of rows) out[TASK_OF[purpose]] += spent;
    return out;
  }

  /** What every organization spent on the keys of the server, deleted ones included. Its month is the one of UTC. */
  private async serverSpentMicros(db: Db | Tx = this.db): Promise<number> {
    const [row] = await db
      .select({ spent: total })
      .from(aiUsage)
      .where(
        and(
          eq(aiUsage.paidByServer, true),
          sql`${aiUsage.createdAt} >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`,
        ),
      );
    return row!.spent;
  }
  private get serverLimitMicros() {
    return Math.round(this.config.AI_SERVER_MONTHLY_LIMIT_USD * 1_000_000);
  }

  /** The other organizations may have used it all: this one can do nothing about it. */
  async serverLimitReached(): Promise<boolean> {
    return (await this.serverSpentMicros()) >= this.serverLimitMicros;
  }

  /** Whether something is left to ask this service one more time. */
  async left(workspaceId: string, { paidBy, limitMicros, price }: Route): Promise<boolean> {
    if (!price) return true;
    if (paidBy === 'server' && (await this.serverLimitReached())) return false;
    return (await this.spentMicros(workspaceId, paidBy)) < limitMicros;
  }

  /** The id of the reservation, or null when the limit would be passed. */
  async reserve(
    { service, model, paidBy, limitMicros }: Pick<Route, 'service' | 'model' | 'paidBy' | 'limitMicros'>,
    use: { workspaceId: string; callId: string | null; purpose: AiPurpose; costMicros: number },
  ): Promise<string | null> {
    if (service === 'local') throw new Error('The programs of this server cost nothing');
    const { workspaceId, costMicros } = use;
    return this.db.transaction(async (tx) => {
      // Always the organization first, then the server: nobody waits for each other in a circle.
      await lock(tx, `ai:${workspaceId}`);
      if ((await this.spentMicros(workspaceId, paidBy, tx)) + costMicros > limitMicros) return null;
      if (paidBy === 'server') {
        await lock(tx, 'ai:server');
        if ((await this.serverSpentMicros(tx)) + costMicros > this.serverLimitMicros) return null;
      }
      const [row] = await tx
        .insert(aiUsage)
        .values({ ...use, provider: service, model, paidByServer: paidBy === 'server' })
        .returning({ id: aiUsage.id });
      return row!.id;
    });
  }

  async settle(id: string, costMicros: number, real: Settled) {
    await this.db
      .update(aiUsage)
      .set({ ...real, costMicros, settledAt: new Date() })
      .where(eq(aiUsage.id, id));
  }

  /** The service refused the request: nothing was billed. */
  async release(id: string) {
    await this.db.delete(aiUsage).where(eq(aiUsage.id, id));
  }
}
