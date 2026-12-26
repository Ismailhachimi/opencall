import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Context } from '../auth/context.js';
import type { Realtime } from '../realtime/realtime.js';
import { ContactsController } from './contacts.controller.js';

// Needs a database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('looking for a contact', () => {
  const { db, pool } = createDb(url!);
  const realtime = { changed: () => {} } as unknown as Realtime;
  const controller = new ContactsController(db, realtime);
  let [ctx, other]: Context[] = [];
  const create = (of: Context, firstName: string, lastName: string, company: string, phone: string) =>
    controller.create(of, { firstName, lastName, company, email: '', notes: '', phones: [phone] });
  const find = async (search: string, of = ctx!) =>
    (await controller.list(of, search)).map((c) => `${c.firstName} ${c.lastName}`.trim() || c.company);

  beforeAll(async () => {
    const rows = await db
      .insert(schema.workspaces)
      .values(['A', 'B'].map((name) => ({ name, country: 'FR', timezone: 'Europe/Paris' })))
      .returning();
    [ctx, other] = rows.map((w) => ({ workspaceId: w.id }) as Context);
    await create(ctx!, 'Élodie', 'Lefèvre', 'Hôtel du Cœur', '+33639981001');
    await create(ctx!, 'Marie', 'Girard', 'Studio 1234', '+33639981002');
    await create(ctx!, 'Jean-Pierre', 'Roche', '100 % Bois', '+33639981003');
    await create(ctx!, '', '', 'L’Atelier_Nord', '+33639981004');
    await create(other!, 'Élodie', 'Ailleurs', '', '+33639981001');
  });
  afterAll(async () => {
    for (const c of [ctx, other])
      if (c) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, c.workspaceId));
    await pool.end();
  });

  it.each([
    ['elodie', 'Élodie Lefèvre'],
    ['ÉLODIE', 'Élodie Lefèvre'],
    ['lefevre elo', 'Élodie Lefèvre'],
    ['coeur', 'Élodie Lefèvre'],
    ['girard marie', 'Marie Girard'],
    ['  Marie   girard ', 'Marie Girard'],
    ['studio 1234', 'Marie Girard'],
    ['jean pierre', 'Jean-Pierre Roche'],
    ['roche jean-pierre', 'Jean-Pierre Roche'],
    ['100 %', 'Jean-Pierre Roche'],
    ["l'atelier", 'L’Atelier_Nord'],
    ['r_n', 'L’Atelier_Nord'],
    ['06 39 98 10 02', 'Marie Girard'],
    ['+33 6 39 98 10 02', 'Marie Girard'],
    ['girard 1002', 'Marie Girard'],
  ])('%s', async (typed, found) => {
    expect(await find(typed)).toEqual([found]);
  });

  it('wants every word, and stays in its organization', async () => {
    expect(await find('elodie girard')).toEqual([]);
    expect(await find('girard 1001')).toEqual([]);
    expect(await find('\\')).toEqual([]);
    expect(await find('elodie', other)).toEqual(['Élodie Ailleurs']);
    expect(await find('')).toHaveLength(4);
    expect(await find(' - ')).toHaveLength(4);
  });
});
