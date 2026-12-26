import { randomInt, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@opencall/db';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Context } from '../auth/context.js';
import { CallsController } from '../calls/calls.controller.js';
import type { CallEngine } from '../calls/engine.js';
import type { CallViews } from '../calls/views.js';
import type { Config } from '../common/config.js';
import { Storage } from '../common/storage.js';
import type { WebhookDispatcher } from '../integrations/webhook-dispatcher.js';
import type { Realtime } from '../realtime/realtime.js';
import type { Directory } from '../workspace/directory.js';
import { AccessLog } from './access-log.js';
import { Eraser } from './eraser.js';
import { Erasure } from './erasure.js';
import { ErasureJournal } from './erasure-journal.js';
import { expiresAt } from './expiry.js';
import { Retention } from './retention.js';
import { PhoneRules } from './rules.js';
import { PrivacySettings } from './settings.js';

// Needs an empty database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

describe.skipIf(!url)('deleting, on a real database', () => {
  const { db, pool } = createDb(url!);
  let dir: string;
  let ctx: Context;
  let storage: Storage;
  let rules: PhoneRules;
  let eraser: Eraser;
  let erasure: Erasure;
  let retention: Retention;
  let accessLog: AccessLog;
  let settings: PrivacySettings;
  let controller: CallsController;
  const told = vi.fn(async (_workspace: string, _numbers: string[]) => {});

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'opencall-privacy-'));
    await mkdir(join(dir, 'recordings'));
    const values = { name: 'Test', country: 'FR', timezone: 'Europe/Paris' };
    const [workspace] = await db.insert(schema.workspaces).values(values).returning();
    const userId = randomUUID();
    await db.insert(schema.user).values({ id: userId, name: 'Test', email: `${userId}@example.test` });
    const [member] = await db
      .insert(schema.members)
      .values({ workspaceId: workspace!.id, userId, role: 'owner' })
      .returning();
    ctx = { workspaceId: workspace!.id, memberId: member!.id, role: 'owner' } as Context;
    storage = new Storage({ STORAGE_DIR: dir, s3: null });
    rules = new PhoneRules(db, { APP_SECRET: 'x'.repeat(40) } as Config);
    eraser = new Eraser(db, storage);
    accessLog = new AccessLog(db);
    const webhooks = { personErased: told } as unknown as WebhookDispatcher;
    const realtime = { changed: () => {} } as unknown as Realtime;
    erasure = new Erasure(db, rules, eraser, accessLog, webhooks, realtime, new ErasureJournal(storage));
    settings = new PrivacySettings(db);
    retention = new Retention(db, settings, eraser, erasure);
    const [engine, views, directory] = [{} as CallEngine, {} as CallViews, {} as Directory];
    controller = new CallsController(db, engine, views, directory, realtime, storage, accessLog);
  });
  afterAll(async () => {
    if (ctx) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId));
    await pool.end();
    if (dir) await rm(dir, { recursive: true });
  });

  /** A call with something in every table that keeps a trace of it. The word `mark` is what must disappear. */
  async function call(remote: string, at = new Date(), more: Partial<typeof schema.calls.$inferInsert> = {}) {
    const mark = `mark${randomUUID().slice(0, 8)}`;
    const { workspaceId, memberId } = ctx;
    const [row] = await db
      .insert(schema.calls)
      .values({
        workspaceId,
        direction: 'inbound',
        status: 'ended',
        remote,
        room: `test-${randomUUID()}`,
        remoteIdentity: `sip_${remote}`,
        capture: 'recording',
        startedAt: at,
        ...more,
      })
      .returning();
    const callId = row!.id;
    const file = `recordings/${mark}.mp3`;
    await writeFile(join(dir, file), mark);
    const [recording] = await db
      .insert(schema.recordings)
      .values({ callId, kind: 'call', status: 'ready', file, createdAt: at })
      .returning();
    const of = { workspaceId, callId, createdAt: at };
    const segments = [{ voice: 'them' as const, startMs: 0, endMs: 1, text: mark, words: [] }];
    await db.insert(schema.transcripts).values({ ...of, recordingId: recording!.id, segments, body: mark });
    const content = { summary: mark } as never;
    await db.insert(schema.callInsights).values({ ...of, content, nextStep: mark });
    const advice = [{ observation: mark }] as never;
    await db.insert(schema.coachingNotes).values({ ...of, memberId, advice });
    const times = { usMs: 1, themMs: 1, usLongestMs: 1, themLongestMs: 1, usInterrupts: 0, silenceMs: 0 };
    await db.insert(schema.callMetrics).values({ ...of, ...times });
    await db.insert(schema.callReviews).values({ ...of, memberId, reviewerId: memberId, good: mark });
    await db.insert(schema.notes).values({ callId, memberId, body: mark, createdAt: at });
    const usage = { purpose: 'insight', provider: 'mistral', model: 'test', costMicros: 1 } as const;
    await db.insert(schema.aiUsage).values({ ...of, ...usage });
    await accessLog.record(ctx, 'play', callId);
    return { id: callId, mark, file, gapId: await ask(`Question ${mark}`, mark, [callId]) };
  }

  async function ask(question: string, mine: string, callIds: string[], createdAt = new Date()) {
    const { workspaceId } = ctx;
    const [gap] = await db.insert(schema.kbGaps).values({ workspaceId, question, createdAt }).returning();
    for (const [i, callId] of callIds.entries()) {
      const quote = i ? 'What somebody else said' : mine;
      await db.insert(schema.kbGapCalls).values({ workspaceId, gapId: gap!.id, callId, quote, atMs: 0 });
    }
    return gap!.id;
  }

  /** Tables, whichever they are, that still hold this word. */
  async function tablesWith(word: string): Promise<string[]> {
    const { rows } = await db.execute<{ name: string }>(
      sql`select table_name as name from information_schema.tables
          where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
    );
    const found: string[] = [];
    for (const { name } of rows) {
      const table = sql.identifier(name);
      const { rows: hits } = await db.execute(
        sql`select 1 from ${table} t where t::text like ${`%${word}%`} limit 1`,
      );
      if (hits.length) found.push(name);
    }
    return found;
  }
  const gapExists = async (id: string) =>
    (await db.select().from(schema.kbGaps).where(eq(schema.kbGaps.id, id))).length > 0;
  const EVERYWHERE = [
    'call_insights',
    'call_reviews',
    'coaching_notes',
    'kb_gap_calls',
    'kb_gaps',
    'notes',
    'recordings',
    'transcripts',
  ];
  const phone = () => `+33199${randomInt(1e5, 1e6)}`;

  it('erases a person from every table', async () => {
    const [jean, other] = [phone(), phone()];
    const [contact] = await db
      .insert(schema.contacts)
      .values({ workspaceId: ctx.workspaceId, firstName: 'Jean' })
      .returning();
    const phones = { workspaceId: ctx.workspaceId, contactId: contact!.id, e164: jean };
    await db.insert(schema.contactPhones).values(phones);
    await rules.set(ctx.workspaceId, jean, { doNotCall: true }, ctx.memberId);
    const one = await call(jean, ago(1), { contactId: contact!.id });
    const theirs = await call(other, ago(1));
    // Asked by two people: it stays, without the words of the one who leaves.
    const shared = await ask('Do you deliver?', one.mark, [one.id, theirs.id]);
    // Noted by a colleague before this person called.
    const ours = await ask('Do you repair?', one.mark, [one.id], ago(2));
    expect(await tablesWith(one.mark)).toEqual(EVERYWHERE);

    await erasure.run(ctx, jean);
    expect(await tablesWith(one.mark)).toEqual([]);
    expect(await tablesWith(jean)).toEqual([]);
    expect(existsSync(join(dir, one.file))).toBe(false);
    expect([await gapExists(one.gapId), await gapExists(shared), await gapExists(ours)]).toEqual([
      false,
      true,
      true,
    ]);
    expect(await tablesWith(theirs.mark), 'somebody else').toEqual(EVERYWHERE);
    expect((await rules.of(ctx.workspaceId, jean)).doNotCall).toBe(true);
  });

  it('erases again after an older database is restored', async () => {
    const jean = phone();
    const person = async () => {
      const [contact] = await db
        .insert(schema.contacts)
        .values({ workspaceId: ctx.workspaceId, firstName: 'Jean', createdAt: ago(3) })
        .returning();
      const ids = { workspaceId: ctx.workspaceId, contactId: contact!.id };
      await db.insert(schema.contactPhones).values({ ...ids, e164: jean });
      return call(jean, ago(2), { contactId: contact!.id });
    };
    await person();
    await rules.set(ctx.workspaceId, jean, { doNotCall: true }, ctx.memberId);
    await erasure.run(ctx, jean);

    // As it was before the erasure, and before this person asked not to be called.
    await db.delete(schema.erasures).where(eq(schema.erasures.workspaceId, ctx.workspaceId));
    await db.delete(schema.phoneRules).where(eq(schema.phoneRules.workspaceId, ctx.workspaceId));
    const back = await person();
    // Cut by a crash, and written by a workspace that is gone.
    await appendFile(join(dir, 'erasures.jsonl'), `\n{"id":"\n{"id":"x","workspaceId":"${randomUUID()}"}`);
    await erasure.replay();
    await retention.sweep(ctx.workspaceId, new Date());
    expect(await tablesWith(back.mark)).toEqual([]);
    expect(await tablesWith(jean)).toEqual([]);
    expect(existsSync(join(dir, back.file))).toBe(false);
    expect((await rules.of(ctx.workspaceId, jean)).doNotCall).toBe(true);

    // Not a second time: the same person is a customer again.
    const later = await call(jean, new Date());
    await erasure.replay();
    await retention.sweep(ctx.workspaceId, new Date());
    expect(await tablesWith(later.mark)).toEqual(EVERYWHERE);
  });

  it('forgets a refused call, even what was written about it afterwards', async () => {
    const refused = await call(phone());
    await db.transaction((tx) => eraser.derived(tx, [refused.id]));
    expect(await tablesWith(refused.mark)).toEqual(['call_reviews', 'notes', 'recordings', 'transcripts']);
    // An analysis that was running when the person refused.
    const late = { workspaceId: ctx.workspaceId, callId: refused.id };
    await db.insert(schema.callInsights).values({ ...late, nextStep: refused.mark });
    const gapId = await ask(`Late ${refused.mark}`, refused.mark, [refused.id]);
    const old = { createdAt: ago(1) };
    await db.update(schema.recordings).set(old).where(eq(schema.recordings.callId, refused.id));
    await db.update(schema.calls).set({ capture: 'refused' }).where(eq(schema.calls.id, refused.id));
    await retention.sweep(ctx.workspaceId, new Date());
    // What our own people wrote stays.
    expect(await tablesWith(refused.mark)).toEqual(['call_reviews', 'notes']);
    expect(await gapExists(gapId)).toBe(false);
  });

  it('deletes each thing at its age', async () => {
    const [month, half, year, kept] = [
      await call(phone(), ago(31)),
      await call(phone(), ago(181)),
      await call(phone(), ago(366)),
      await call(phone(), ago(366), { holdUntil: new Date(Date.now() + DAY), holdReason: 'Claim' }),
    ];
    await retention.sweep(ctx.workspaceId, new Date());
    const files = ['recordings', 'transcripts'];
    expect(await tablesWith(month.mark)).toEqual(EVERYWHERE.filter((t) => !files.includes(t)));
    expect(await tablesWith(half.mark)).toEqual(['notes']);
    expect(await tablesWith(year.mark)).toEqual([]);
    expect(await tablesWith(year.id)).toEqual([]);
    expect(await tablesWith(kept.mark)).toEqual(EVERYWHERE);
    expect([month, half, year, kept].map((c) => existsSync(join(dir, c.file)))).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  // ---------------------------------------------------------------- Kept for a dispute, at the last moment

  const inAWeek = () => new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  const keep = (id: string) => controller.holdForDispute(ctx, id, { until: inAWeek(), reason: 'Claim' });
  /** Runs `work` while somebody is putting this call on hold: written, not yet committed when `work` begins. */
  async function whileKeeping(id: string, work: () => Promise<unknown>) {
    let running: Promise<unknown> | undefined;
    await db.transaction(async (tx) => {
      const held = { holdUntil: new Date(Date.now() + 7 * DAY), holdReason: 'Claim' };
      await tx.update(schema.calls).set(held).where(eq(schema.calls.id, id));
      running = work();
      await new Promise((r) => setTimeout(r, 300));
    });
    await running;
  }

  it('a call put on hold while the old ones are being deleted is kept', async () => {
    for (const days of [31, 366]) {
      const { id, file, mark } = await call(phone(), ago(days));
      await whileKeeping(id, () => retention.sweep(ctx.workspaceId, new Date()));
      expect(existsSync(join(dir, file))).toBe(true);
      expect(await tablesWith(mark)).toEqual(expect.arrayContaining(['recordings', 'transcripts', 'notes']));
    }
  });

  it('a hold that comes too late is refused', async () => {
    const { id, file } = await call(phone(), ago(366));
    // Young enough to go with its call, and not before.
    await db
      .update(schema.recordings)
      .set({ createdAt: ago(1) })
      .where(eq(schema.recordings.callId, id));
    let answer: Promise<unknown> | undefined;
    const remove = vi.spyOn(storage, 'remove').mockImplementationOnce(async (files) => {
      answer = keep(id).then(
        () => 'kept',
        (error) => error.status,
      );
      await new Promise((r) => setTimeout(r, 300));
      remove.mockRestore();
      return storage.remove(files);
    });
    await retention.sweep(ctx.workspaceId, new Date());
    expect(await answer).toBe(404);
    expect(await db.select().from(schema.calls).where(eq(schema.calls.id, id))).toEqual([]);
    expect(existsSync(join(dir, file))).toBe(false);
    await expect(keep(randomUUID())).rejects.toThrow('Not Found');
  });

  it('an erasure waits for a call put on hold at the same moment', async () => {
    const jean = phone();
    const { id, file } = await call(jean, ago(1));
    await whileKeeping(id, () => erasure.run(ctx, jean));
    const read = async () => (await db.select().from(schema.calls).where(eq(schema.calls.id, id)))[0]!;
    expect(await read()).toMatchObject({ remote: jean, holdReason: 'Claim' });
    expect(existsSync(join(dir, file))).toBe(true);
    // Erased by itself when the date passes.
    await erasure.finish(ctx.workspaceId, new Date(Date.now() + 9 * DAY));
    expect(await read()).toMatchObject({ remote: 'anonymous', holdReason: null });
    expect(existsSync(join(dir, file))).toBe(false);
  });

  // ---------------------------------------------------------------- The numbers a person had before

  it('forgets the numbers this person had before', async () => {
    const [before, now] = [phone(), phone()];
    const [contact] = await db
      .insert(schema.contacts)
      .values({ workspaceId: ctx.workspaceId, firstName: 'Jean' })
      .returning();
    const ids = { workspaceId: ctx.workspaceId, contactId: contact!.id };
    await db.insert(schema.contactPhones).values({ ...ids, e164: now });
    await rules.set(ctx.workspaceId, before, { neverRecord: true }, ctx.memberId);
    await call(before, ago(2), { contactId: contact!.id });
    told.mockClear();
    await erasure.run(ctx, now);
    expect([await tablesWith(before), await tablesWith(now)]).toEqual([[], []]);
    expect((await rules.of(ctx.workspaceId, before)).neverRecord).toBe(true);
    // Their messages are removed too, and other tools forget both.
    expect(told.mock.calls[0]![1].sort()).toEqual([before, now].sort());
  });

  // ---------------------------------------------------------------- The first month after an update

  it('deletes nothing for its age until the owner had time to choose, or has chosen', async () => {
    const expireFrom = new Date(Date.now() + 30 * DAY);
    await settings.settings(ctx.workspaceId);
    const mine = eq(schema.privacySettings.workspaceId, ctx.workspaceId);
    await db.update(schema.privacySettings).set({ expireFrom }).where(mine);
    const jean = phone();
    const [old, refused, erased] = [
      await call(phone(), ago(400)),
      await call(phone(), ago(1), { capture: 'refused' }),
      await call(jean, ago(400), { holdUntil: ago(1) }),
    ];
    const request = { workspaceId: ctx.workspaceId, hash: rules.hash(ctx.workspaceId, jean) };
    await db.insert(schema.erasures).values(request);
    await retention.sweep(ctx.workspaceId, new Date());
    expect(await tablesWith(old.mark)).toEqual(EVERYWHERE);
    expect(existsSync(join(dir, old.file))).toBe(true);
    // What people asked for does not wait.
    expect(await tablesWith(refused.mark)).toEqual(['call_reviews', 'notes']);
    expect(await tablesWith(erased.mark)).toEqual([]);

    // The date shown is the real one.
    const row = await settings.settings(ctx.workspaceId);
    expect((await settings.view(ctx.workspaceId)).expireFrom).toBe(expireFrom.toISOString());
    const recording = { kind: 'call' as const, createdAt: ago(400) };
    const past = { startedAt: ago(400), holdUntil: null };
    expect(expiresAt(recording, past, row)).toEqual(expireFrom);
    expect(expiresAt({ ...recording, createdAt: ago(-10) }, { ...past, startedAt: ago(-10) }, row)).toEqual(
      new Date(ago(-10).getTime() + 30 * DAY),
    );

    // Another setting changes nothing to it. The periods, even the same ones, end the wait.
    await settings.save(settings.preview(row, { privacyContact: 'Jean' }, ctx));
    expect((await settings.view(ctx.workspaceId)).expireFrom).not.toBeNull();
    await settings.save(settings.preview(row, { recordingDays: 30 }, ctx));
    expect((await settings.view(ctx.workspaceId)).expireFrom).toBeNull();
    await retention.sweep(ctx.workspaceId, new Date());
    expect(await tablesWith(old.mark)).toEqual([]);
    expect(existsSync(join(dir, old.file))).toBe(false);
  });

  it('starts deleting by itself when the month is over', async () => {
    const mine = eq(schema.privacySettings.workspaceId, ctx.workspaceId);
    await db
      .update(schema.privacySettings)
      .set({ expireFrom: ago(0.01) })
      .where(mine);
    const old = await call(phone(), ago(400));
    expect((await settings.view(ctx.workspaceId)).expireFrom).toBeNull();
    await retention.sweep(ctx.workspaceId, new Date());
    expect(await tablesWith(old.mark)).toEqual([]);
  });

  it('a listening is one line, even when the player opens several requests at once', async () => {
    const { id } = await call(phone());
    await db.delete(schema.accessLog).where(eq(schema.accessLog.callId, id));
    await Promise.all(Array.from({ length: 8 }, () => accessLog.record(ctx, 'play', id)));
    expect(await db.select().from(schema.accessLog).where(eq(schema.accessLog.callId, id))).toHaveLength(1);
  });
});
