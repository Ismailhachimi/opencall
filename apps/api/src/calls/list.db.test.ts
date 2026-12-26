import { randomUUID } from 'node:crypto';
import { listCallsInput } from '@opencall/contracts';
import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Context } from '../auth/context.js';
import { PhoneRules } from '../privacy/rules.js';
import { PrivacySettings } from '../privacy/settings.js';
import type { Realtime } from '../realtime/realtime.js';
import { CallsController } from './calls.controller.js';
import { CallViews } from './views.js';

const url = process.env.TEST_DATABASE_URL;
const { calls, members, recordings, user, workspaces } = schema;

describe.skipIf(!url)('the list of calls', () => {
  const { db, pool } = createDb(url!);
  let ctx: Context;
  let controller: CallsController;
  let somebody: string;

  beforeAll(async () => {
    const [workspace] = await db
      .insert(workspaces)
      .values({ name: 'List', country: 'FR', timezone: 'Europe/Paris' })
      .returning();
    const id = randomUUID();
    await db.insert(user).values({ id, name: 'Emma', email: `${id}@example.com` });
    const [member] = await db
      .insert(members)
      .values({ workspaceId: workspace!.id, userId: id, role: 'agent' })
      .returning();
    somebody = member!.id;
    ctx = { workspaceId: workspace!.id, memberId: somebody, role: 'agent' } as Context;
    const views = new CallViews(db, new PrivacySettings(db), new PhoneRules(db));
    const realtime = { changed: () => {} } as unknown as Realtime;
    controller = Object.assign(Object.create(CallsController.prototype), { db, views, realtime });
  });
  afterAll(async () => {
    await db.delete(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    await pool.end();
  });

  const start = Date.parse('2026-12-21T09:00:00Z');
  /** `at` and `lasted` in seconds. */
  async function call(at: number, lasted: number, rest: Partial<typeof calls.$inferInsert>) {
    const startedAt = new Date(start + at * 1000);
    const [row] = await db
      .insert(calls)
      .values({
        workspaceId: ctx.workspaceId,
        direction: 'inbound',
        status: 'ended',
        remoteIdentity: 'x',
        remote: '+33639980001',
        room: randomUUID(),
        startedAt,
        answeredAt: rest.outcome === 'answered' ? startedAt : null,
        endedAt: new Date(startedAt.getTime() + lasted * 1000),
        ...rest,
      })
      .returning({ id: calls.id });
    return row!.id;
  }
  const list = (input: object) => controller.list(ctx, listCallsInput.parse(input));
  const ids = async (input: object) => (await list(input)).map((c) => c.id);

  it('asks to file what was said, and what nobody has answered yet', async () => {
    const forgotten = await call(0, 20, { outcome: 'missed' });
    const missed = await call(100, 20, { outcome: 'missed', remote: '+33639980002' });
    await call(200, 20, { direction: 'outbound', outcome: 'no_answer', remote: '+33639980002' });
    expect(await ids({}), 'an attempt changes nothing').toEqual([missed, forgotten]);
    const talk = await call(300, 90, {
      direction: 'outbound',
      outcome: 'answered',
      remote: '+33639980002',
      agentId: somebody,
    });
    expect(await ids({}), 'we have spoken').toEqual([talk, forgotten]);
    expect(await ids({ view: 'missed' }), 'nothing is lost').toEqual([missed, forgotten]);

    expect(await ids({ who: somebody })).toEqual([talk]);
    expect(await ids({ who: 'none' })).toEqual([forgotten]);

    await controller.file(ctx, { ids: [talk, forgotten], done: true });
    expect(await ids({})).toEqual([]);
    await controller.file(ctx, { ids: [talk], done: false });
    expect(await ids({})).toEqual([talk]);
    await controller.file({ ...ctx, workspaceId: randomUUID() }, { ids: [talk], done: true });
    expect(await ids({}), 'from another organization').toEqual([talk]);
  });

  it('does not count the message in the wait', async () => {
    const id = await call(1000, 200, { outcome: 'voicemail', remote: '+33639980003' });
    await db.insert(recordings).values({
      callId: id,
      kind: 'voicemail',
      status: 'ready',
      file: 'x',
      durationMs: 180_000,
      startedAt: new Date(start + 1020 * 1000),
    });
    const [seen] = await list({ view: 'voicemail' });
    expect(seen).toMatchObject({ id, waitSec: 20, voicemailSec: 180 });
  });
});
