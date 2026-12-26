import { randomUUID } from 'node:crypto';
import { createDb, schema } from '@opencall/db';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../common/config.js';
import type { Directory } from './directory.js';
import { Memberships } from './memberships.js';

// Needs a database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const { workspaces, user, members, teams, teamMembers, connections, numbers, numberAssignees } = schema;

describe.skipIf(!url)('somebody joins', () => {
  const { db, pool } = createDb(url!);
  const memberships = new Memberships(db, {} as Config, {} as Directory);
  const made: string[] = [];
  let workspaceId = '';
  let connectionId = '';
  let boss = '';
  let left = '';

  const person = async () => {
    const id = randomUUID();
    await db.insert(user).values({ id, name: 'Test', email: `${id}@example.test` });
    return id;
  };
  const organization = async () => {
    const [workspace] = await db
      .insert(workspaces)
      .values({ name: 'Test', country: 'FR', timezone: 'Europe/Paris' })
      .returning();
    made.push(workspace!.id);
    const [connection] = await db
      .insert(connections)
      .values({ workspaceId: workspace!.id, kind: 'simulator', label: 'x', secret: 'x' })
      .returning();
    return { workspaceId: workspace!.id, connectionId: connection!.id };
  };
  const number = async (
    label: string,
    rings: { memberId?: string; teamId?: string }[],
    of = { workspaceId, connectionId },
  ) => {
    const e164 = `+331990${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`;
    const [row] = await db
      .insert(numbers)
      .values({ ...of, label, e164, timezone: 'Europe/Paris' })
      .returning();
    if (rings.length)
      await db.insert(numberAssignees).values(rings.map((r) => ({ ...r, numberId: row!.id })));
    return row!.id;
  };
  const join = async (userId: string, workspace = workspaceId) => {
    await db.transaction((tx) => memberships.join(tx, { workspaceId: workspace, userId, role: 'agent' }));
    const [member] = await db
      .select()
      .from(members)
      .where(and(eq(members.userId, userId), eq(members.workspaceId, workspace)));
    return member!.id;
  };
  /** Labels of the numbers that ring this person by name. */
  const ringing = async (memberId: string) =>
    (
      await db
        .select({ label: numbers.label })
        .from(numberAssignees)
        .innerJoin(numbers, eq(numbers.id, numberAssignees.numberId))
        .where(eq(numberAssignees.memberId, memberId))
    )
      .map((n) => n.label)
      .sort();

  beforeAll(async () => {
    ({ workspaceId, connectionId } = await organization());
    const [first, gone] = await db
      .insert(members)
      .values([
        { workspaceId, userId: await person(), role: 'owner' as const },
        { workspaceId, userId: await person(), role: 'agent' as const, removedAt: new Date() },
      ])
      .returning();
    [boss, left] = [first!.id, gone!.id];
    const [team] = await db.insert(teams).values({ workspaceId, name: 'Sales' }).returning();
    await db.insert(teamMembers).values({ teamId: team!.id, memberId: boss });
    await number('everybody', [{ memberId: boss }]);
    await number('nobody', []);
    await number('everybody and a team', [{ memberId: boss }, { teamId: team!.id }]);
  });
  afterAll(async () => {
    if (made.length) await db.delete(workspaces).where(inArray(workspaces.id, made));
    await pool.end();
  });

  it('rings where everybody rang, and nowhere else', async () => {
    const other = await organization();
    const [stranger] = await db
      .insert(members)
      .values({ workspaceId: other.workspaceId, userId: await person(), role: 'owner' })
      .returning();
    await number('of somebody else', [{ memberId: stranger!.id }], other);
    const paul = await join(await person());
    expect(await ringing(paul)).toEqual(['everybody']);
    // One chosen person is not everybody any more.
    await number('one of two', [{ memberId: boss }]);
    expect(await ringing(await join(await person()))).toEqual(['everybody']);
    expect(await ringing(stranger!.id)).toEqual(['of somebody else']);
  });

  it('does not count those who left, and takes them back like the others', async () => {
    const [row] = await db.select().from(members).where(eq(members.id, left));
    expect(await join(row!.userId)).toBe(left);
    expect(await ringing(left)).toEqual(['everybody']);
    expect(
      await db
        .select()
        .from(members)
        .where(and(eq(members.id, left), isNotNull(members.removedAt))),
    ).toEqual([]);
  });

  it('counts people who join at the same moment', async () => {
    const together = await Promise.all(Array.from({ length: 5 }, person));
    const ids = await Promise.all(together.map((userId) => join(userId)));
    for (const id of ids) expect(await ringing(id)).toEqual(['everybody']);
  });

  it('is undone with the rest of the joining', async () => {
    const userId = await person();
    const failing = db.transaction(async (tx) => {
      await memberships.join(tx, { workspaceId, userId, role: 'agent' });
      throw new Error('stop');
    });
    await expect(failing).rejects.toThrow('stop');
    expect(await db.select().from(members).where(eq(members.userId, userId))).toEqual([]);
  });

  it('leaves by themselves, except the last owner', async () => {
    const here = await organization();
    const mine = { workspaceId: here.workspaceId };
    const [olivia, omar] = await db
      .insert(members)
      .values([
        { ...mine, userId: await person(), role: 'owner' as const },
        { ...mine, userId: await person(), role: 'owner' as const },
      ])
      .returning();
    const line = await number('shared', [{ memberId: olivia!.id }, { memberId: omar!.id }], here);
    // Both at once: one of them stays.
    const both = await Promise.allSettled(
      [olivia!, omar!].map(({ id }) => memberships.leave({ ...mine, memberId: id })),
    );
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const left = await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.workspaceId, here.workspaceId), isNull(members.removedAt)));
    expect(left).toHaveLength(1);
    const rings = await db.select().from(numberAssignees).where(eq(numberAssignees.numberId, line));
    expect(rings.map((r) => r.memberId)).toEqual([left[0]!.id]);
    await expect(memberships.leave({ ...mine, memberId: left[0]!.id })).rejects.toThrow('the only owner');
    // An agent goes when they want.
    const agent = await join(await person(), here.workspaceId);
    await memberships.leave({ ...mine, memberId: agent });
    expect(await ringing(agent)).toEqual([]);
  });
});
