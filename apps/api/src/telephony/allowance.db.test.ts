import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Config } from '../common/config.js';
import { Allowance } from './allowance.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('the numbers of a plan', () => {
  const { db, pool } = createDb(url!);
  const allowance = new Allowance(db, {
    MANAGED_NUMBERS: 1,
    MANAGED_MINUTES: 5,
    MANAGED_COUNTRIES: ['FR'],
  } as Config);
  let workspaceId = '';
  afterAll(async () => {
    if (workspaceId) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await pool.end();
  });

  it('gives the last place to one of two people who ask at once, and tells the other', async () => {
    const values = { name: 'Test', country: 'FR', timezone: 'Europe/Paris' };
    workspaceId = (await db.insert(schema.workspaces).values(values).returning())[0]!.id;
    const [connection] = await db
      .insert(schema.connections)
      .values({ workspaceId, kind: 'twilio', label: 'Test', secret: '-', managed: true })
      .returning();
    const connectionId = connection!.id;
    let arrived = 0;
    let both = () => {};
    const together = new Promise<void>((resolve) => {
      both = resolve;
    });
    const digits = String(Date.now()).slice(-7);
    // As `createNumber` does: the number first, then the place in the plan.
    const take = (e164: string) =>
      db.transaction(async (tx) => {
        await tx
          .insert(schema.numbers)
          .values({ workspaceId, connectionId, e164, label: 'Test', timezone: 'Europe/Paris' });
        if (++arrived === 2) both();
        await together;
        await allowance.reserveNumber(tx, workspaceId);
        await tx
          .insert(schema.numberPurchases)
          .values({ workspaceId, connectionId, e164, managed: true, currency: 'USD' });
      });
    const results = await Promise.allSettled([take(`+331${digits}0`), take(`+331${digits}1`)]);
    const refused = results.filter((r) => r.status === 'rejected').map((r) => (r.reason as Error).message);
    expect(refused).toEqual([expect.stringContaining('Your plan includes 1 number')]);
  });
});
