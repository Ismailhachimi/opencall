import { randomUUID } from 'node:crypto';
import { createDb, schema } from '@opencall/db';
import { eq, inArray } from 'drizzle-orm';
import { expect, it } from 'vitest';
import type { Context } from '../auth/context.js';
import type { Config } from '../common/config.js';
import { Devices } from './devices.js';

// Needs a database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;

it.skipIf(!url)('knows whose devices ring, and forgets them', async () => {
  const { db, pool } = createDb(url!);
  const users = ['ann', 'bob'].map((name) => ({
    id: randomUUID(),
    name,
    email: `${randomUUID()}@x.example`,
  }));
  const { devices, members, user, workspaces } = schema;
  const spaces = await db
    .insert(workspaces)
    .values(['A', 'B'].map((name) => ({ name, country: 'FR', timezone: 'Europe/Paris' })))
    .returning();
  try {
    await db.insert(user).values(users);
    const join = async (u: number, w: number) => {
      const [row] = await db
        .insert(members)
        .values({ userId: users[u]!.id, workspaceId: spaces[w]!.id, role: 'agent' })
        .returning();
      return { user: { id: users[u]!.id }, memberId: row!.id } as Context;
    };
    const [ann, annElsewhere, bob] = [await join(0, 0), await join(0, 1), await join(1, 0)];
    const all = [ann.memberId, annElsewhere.memberId, bob.memberId];
    const own = new Devices(db, { APP_SECRET: 's'.repeat(32) } as Config);
    const device = (n: number | string) => `https://push.example/${n}`;

    await expect(own.add(ann, 'http://push.example/1')).rejects.toThrow('not secure');
    await own.add(ann, device('shared'));
    await own.add(ann, device('shared'));
    await own.add(annElsewhere, device('shared'));
    expect(await own.owners(all)).toEqual(new Set([ann.memberId, annElsewhere.memberId]));
    // Bob now uses this computer: it rings for him alone.
    await own.add(bob, device('shared'));
    expect(await own.owners(all)).toEqual(new Set([bob.memberId]));
    await own.remove(ann, device('shared'));
    expect(await own.owners(all), 'only its owner turns a device off').toEqual(new Set([bob.memberId]));

    for (let n = 0; n < 7; n++) await own.add(ann, device(n));
    const kept = await db.select().from(devices).where(eq(devices.memberId, ann.memberId));
    expect(kept.map((d) => d.endpoint).sort()).toEqual([2, 3, 4, 5, 6].map(device));

    await db
      .update(devices)
      .set({ seenAt: new Date(Date.now() - 31 * 24 * 3600_000) })
      .where(inArray(devices.memberId, all));
    expect(await own.owners(all), 'nobody has opened OpenCall for a month').toEqual(new Set());
    await own.add(bob, device('shared'));
    await own.remove(bob, device('shared'));
    expect(await own.owners(all)).toEqual(new Set());
  } finally {
    await db.delete(workspaces).where(
      inArray(
        workspaces.id,
        spaces.map((s) => s.id),
      ),
    );
    await db.delete(user).where(
      inArray(
        user.id,
        users.map((u) => u.id),
      ),
    );
    await pool.end();
  }
});
