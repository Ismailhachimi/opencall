import { createDb, schema } from '@opencall/db';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Config } from '../common/config.js';
import { Budget } from './budget.js';

const url = process.env.TEST_DATABASE_URL;
/** Other tests use the same database at the same time. */
const MODEL = 'budget-test';
const mine = eq(schema.aiUsage.model, MODEL);

describe.skipIf(!url)('the key of the server', () => {
  const { db, pool } = createDb(url!);
  const made: string[] = [];
  const limited = (usd: number) => new Budget(db, { AI_SERVER_MONTHLY_LIMIT_USD: usd } as Config);
  const organization = async () => {
    const values = { name: 'Test', country: 'FR', timezone: 'Europe/Paris' };
    const [row] = await db.insert(schema.workspaces).values(values).returning();
    made.push(row!.id);
    return row!.id;
  };
  const MICROS = 1_000_000;
  const spend = (budget: Budget, workspaceId: string, usd: number, paidByServer = true) =>
    budget.reserve(20 * MICROS, usd * MICROS, {
      workspaceId,
      paidByServer,
      callId: null,
      purpose: 'answer',
      provider: 'anthropic',
      model: MODEL,
    });
  const forget = () => db.delete(schema.aiUsage).where(mine);
  afterAll(async () => {
    await forget();
    for (const id of made) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, id));
    await pool.end();
  });

  it('pays up to one limit for everybody, even for organizations that were deleted', async () => {
    const budget = limited(50);
    const [a, b, c] = [await organization(), await organization(), await organization()];
    expect(await spend(budget, a, 20)).toBeTruthy();
    expect(await spend(budget, a, 1), 'its own limit').toBeNull();
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, a));
    expect(await spend(budget, b, 20)).toBeTruthy();
    expect(await budget.serverLimitReached()).toBe(false);
    expect(await spend(budget, c, 11), 'the limit of the server').toBeNull();
    expect(await spend(budget, c, 11, false), 'with its own key').toBeTruthy();
    expect(await spend(budget, c, 9)).toBeTruthy();
    expect(await spend(budget, b, 0), 'a model that costs nothing').toBeTruthy();
    expect(await limited(49).serverLimitReached()).toBe(true);

    await db.update(schema.aiUsage).set({ createdAt: sql`now() - interval '32 days'` }).where(mine);
    expect(await budget.serverLimitReached(), 'another month').toBe(false);
    await forget();
  });

  it('is not passed by many organizations asking at the same time', async () => {
    const budget = limited(5);
    const all = await Promise.all(Array.from({ length: 12 }, organization));
    const given = await Promise.all(all.map((id) => spend(budget, id, 1)));
    expect(given.filter(Boolean)).toHaveLength(5);
  });
});
