import { Inject, Injectable } from '@nestjs/common';
import type { AiProvider } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import type { Usage } from './prices.js';

const { aiUsage, workspaces } = schema;

/**
 * The money of the month. The worst case is reserved before each request and replaced by the real cost after it:
 * two requests at the same time cannot both take what is left. A reservation that never got an answer stays
 * counted, because the provider may have billed it.
 */
@Injectable()
export class Budget {
  constructor(@Inject(DB) private readonly db: Db) {}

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

  /** The id of the reservation, or null when the limit would be passed. */
  async reserve(
    limitMicros: number,
    costMicros: number,
    use: {
      workspaceId: string;
      callId: string | null;
      purpose: 'insight' | 'coaching' | 'answer' | 'draft';
      provider: AiProvider;
      model: string;
    },
  ): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ai:${use.workspaceId}`}, 0))`);
      if ((await this.spentMicros(use.workspaceId, tx)) + costMicros > limitMicros) return null;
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
