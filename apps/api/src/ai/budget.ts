import { Inject, Injectable } from '@nestjs/common';
import type { AiProvider } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, sql } from 'drizzle-orm';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import type { Usage } from './prices.js';

const { aiUsage, workspaces } = schema;
const lock = (tx: Tx, name: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`);

/**
 * The money of the month. The worst case is reserved before each request and replaced by the real cost after it:
 * two requests at the same time cannot both take what is left. A reservation that never got an answer stays
 * counted, because the provider may have billed it.
 */
@Injectable()
export class Budget {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Since the first of the month, in the timezone of the organization. */
  async spentMicros(workspaceId: string, db: Db | Tx = this.db): Promise<number> {
    const [row] = await db
      .select({ spent: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::float8` })
      .from(aiUsage)
      .innerJoin(workspaces, eq(workspaces.id, aiUsage.workspaceId))
      .where(
        and(
          eq(aiUsage.workspaceId, workspaceId),
          sql`${aiUsage.createdAt} >= date_trunc('month', now() at time zone ${workspaces.timezone}) at time zone ${workspaces.timezone}`,
        ),
      );
    return row?.spent ?? 0;
  }

  /** What every organization spent on the key of the server, deleted ones included. Its month is the one of UTC. */
  private async serverSpentMicros(db: Db | Tx = this.db): Promise<number> {
    const [row] = await db
      .select({ spent: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::float8` })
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

  /** The id of the reservation, or null when the limit would be passed. */
  async reserve(
    limitMicros: number,
    costMicros: number,
    use: {
      workspaceId: string;
      paidByServer: boolean;
      callId: string | null;
      purpose: 'insight' | 'coaching' | 'answer' | 'draft' | 'assistant';
      provider: AiProvider;
      model: string;
    },
  ): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      // Always the organization first, then the server: nobody waits for each other in a circle.
      await lock(tx, `ai:${use.workspaceId}`);
      if ((await this.spentMicros(use.workspaceId, tx)) + costMicros > limitMicros) return null;
      if (use.paidByServer) {
        await lock(tx, 'ai:server');
        if ((await this.serverSpentMicros(tx)) + costMicros > this.serverLimitMicros) return null;
      }
      const [row] = await tx
        .insert(aiUsage)
        .values({ ...use, costMicros })
        .returning({ id: aiUsage.id });
      return row!.id;
    });
  }

  async settle(id: string, model: string, usage: Usage, costMicros: number) {
    await this.db
      .update(aiUsage)
      .set({
        model,
        inputTokens: usage.input,
        cacheWriteTokens: usage.cacheWrite,
        cacheReadTokens: usage.cacheRead,
        outputTokens: usage.output,
        costMicros,
        settledAt: new Date(),
      })
      .where(eq(aiUsage.id, id));
  }

  /** The provider refused the request: nothing was billed. */
  async release(id: string) {
    await this.db.delete(aiUsage).where(eq(aiUsage.id, id));
  }
}
