import { randomInt, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EncodedFileOutput, FileInfo, RoomCompositeEgressRequest } from '@livekit/protocol';
import { createDb, schema } from '@opencall/db';
import { and, eq } from 'drizzle-orm';
import { EgressInfo, EgressStatus } from 'livekit-server-sdk';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiSettings } from '../ai/settings.js';
import type { Speech } from '../ai/speech.js';
import type { Assistant } from '../assistant/assistant.js';
import type { Context } from '../auth/context.js';
import type { Config } from '../common/config.js';
import { INBOUND_PREFIX, type LiveKit } from '../common/livekit.js';
import { joinSounds } from '../common/sound.js';
import { Storage } from '../common/storage.js';
import type { Pipeline } from '../conversation/pipeline.js';
import { Transcripts } from '../conversation/transcripts/transcripts.js';
import type { WebhookDispatcher } from '../integrations/webhook-dispatcher.js';
import { Eraser } from '../privacy/eraser.js';
import { PhoneRules } from '../privacy/rules.js';
import { PrivacySettings } from '../privacy/settings.js';
import type { Devices } from '../realtime/devices.js';
import type { Presence } from '../realtime/presence.js';
import type { Realtime } from '../realtime/realtime.js';
import type { Allowance } from '../telephony/allowance.js';
import type { Telephony } from '../telephony/telephony.service.js';
import type { TestCalls } from '../telephony/test-calls.js';
import { Directory } from '../workspace/directory.js';
import { CallEngine } from './engine.js';
import type { Media } from './media.js';
import { Recorder } from './recorder.js';
import type { Timers } from './timers.js';
import { CallViews } from './views.js';
import { WholeRecording } from './whole-recording.js';

// Its own tests are in sound.test.ts, where ffmpeg is.
vi.mock('../common/sound.js', async (original) => ({
  ...(await original<typeof import('../common/sound.js')>()),
  listen: async () => [
    { loud: 0, steps: [0] },
    { loud: 0, steps: [0] },
  ],
  joinSounds: vi.fn(async (_parts, _ms, _music, to: string) => writeFile(to, 'whole')),
}));
// Needs an empty database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const { calls, callEvents, callRings, recordings } = schema;
const { EGRESS_ACTIVE, EGRESS_COMPLETE } = EgressStatus;
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
/** A second of silence. */
const SOUND = Buffer.concat([
  Buffer.from('RIFFxxxxWAVEfmt ', 'latin1'),
  Buffer.from(new Uint32Array([16, 0x10001, 8000, 16_000, 0x100002]).buffer),
  Buffer.from('data', 'latin1'),
  Buffer.from(new Uint32Array([16_000]).buffer),
  Buffer.alloc(16_000),
]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The real engine and recorder on a real database. LiveKit and Redis are replaced: here they lose things. */
describe.skipIf(!url)('calls, when something is lost', () => {
  const { db, pool } = createDb(url!);
  const config = { APP_SECRET: 'x'.repeat(40), LIVEKIT_PUBLIC_URL: '' } as Config;
  let dir: string;
  let ctx: Context;
  let numberId: string;
  let storage: Storage;
  let engine: CallEngine;
  let makeRecorder: () => Recorder;
  let whole: WholeRecording;

  /** What LiveKit knows. */
  let egresses: EgressInfo[] = [];
  let rooms = new Map<string, string[]>();
  const stopEgress = vi.fn(async (_id: string) => {});
  const startEgress = vi.fn(async () => new EgressInfo({ egressId: `EG_${randomUUID()}` }));
  const listEgress = async (q: { egressId?: string; roomName?: string; active?: boolean }) => {
    if (q.egressId && !egresses.some((e) => e.egressId === q.egressId)) {
      throw Object.assign(new Error('unknown'), { code: 'not_found' });
    }
    return egresses.filter(
      (e) =>
        (!q.egressId || e.egressId === q.egressId) &&
        (!q.roomName || e.roomName === q.roomName) &&
        (!q.active || e.status === EGRESS_ACTIVE),
    );
  };
  const schedule = vi.fn(async () => {});
  const play = vi.fn(async (..._: unknown[]) => {});
  const emit = vi.fn();
  const deleteRoom = vi.fn(async (_room: string) => {});
  /** What happens while LiveKit answers. */
  let meanwhile = async () => {};
  const tester = vi.fn(async (): Promise<string | null> => null);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'opencall-calls-'));
    await mkdir(join(dir, 'recordings'));
    const [workspace] = await db
      .insert(schema.workspaces)
      .values({ name: 'Test', country: 'FR', timezone: 'Europe/Paris' })
      .returning();
    const workspaceId = workspace!.id;
    const userId = randomUUID();
    await db.insert(schema.user).values({ id: userId, name: 'Test', email: `${userId}@example.test` });
    const [member] = await db
      .insert(schema.members)
      .values({ workspaceId, userId, role: 'owner' })
      .returning();
    ctx = { workspaceId, memberId: member!.id, role: 'owner', user: { name: 'Test' } } as Context;
    const [connection] = await db
      .insert(schema.connections)
      .values({ workspaceId, kind: 'simulator', label: 'Test', secret: '' })
      .returning();
    const [number] = await db
      .insert(schema.numbers)
      .values({
        workspaceId,
        connectionId: connection!.id,
        e164: `+33199${randomInt(1e5, 1e6)}`,
        label: 'Test',
        timezone: 'Europe/Paris',
        recordMode: 'all',
        recordReason: 'Test',
      })
      .returning();
    numberId = number!.id;
    const notice = {
      numberId,
      kind: 'notice' as const,
      source: 'tts' as const,
      file: `prompts/${numberId}.wav`,
      durationMs: 5000,
    };
    await db.insert(schema.prompts).values(notice);

    storage = new Storage({ STORAGE_DIR: dir, s3: null });
    const livekit = {
      egress: { stopEgress, startEgress, startRoomCompositeEgress: startEgress, listEgress },
      rooms: {
        listRooms: async () => {
          await meanwhile();
          return [...rooms.keys()].map((name) => ({ name }));
        },
        listParticipants: async (room: string) =>
          (rooms.get(room) ?? []).map((identity) => ({
            identity,
            attributes: { 'sip.trunkPhoneNumber': '+33199000000' },
          })),
        deleteRoom,
        removeParticipant: async () => {},
      },
    } as unknown as LiveKit;
    const eraser = new Eraser(db, storage);
    const pipeline = { add: async () => {} } as unknown as Pipeline;
    whole = new WholeRecording(db, storage, eraser);
    makeRecorder = () => new Recorder(db, livekit, storage, pipeline, eraser, whole);
    const presence = { online: async () => new Set() } as unknown as Presence;
    const rules = new PhoneRules(db, config);
    engine = new CallEngine(
      db,
      config,
      livekit,
      { schedule } as unknown as Timers,
      { play, stop: async () => {}, applyHold: async () => {} } as unknown as Media,
      makeRecorder(),
      { changed: () => {}, live: () => {} } as unknown as Realtime,
      presence,
      { ring: async () => {} } as unknown as Devices,
      new Directory(db, presence),
      new CallViews(db, new PrivacySettings(db), rules),
      { emit } as unknown as WebhookDispatcher,
      {} as Allowance,
      rules,
      eraser,
      {} as Telephony,
      { tester } as unknown as TestCalls,
      {} as Assistant,
    );
  });
  beforeEach(() => {
    egresses = [];
    rooms = new Map();
    meanwhile = async () => {};
    vi.clearAllMocks();
  });
  afterAll(async () => {
    if (ctx) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId));
    await pool.end();
    if (dir) await rm(dir, { recursive: true });
  });

  async function makeCall(values: Partial<typeof calls.$inferInsert> = {}) {
    const [row] = await db
      .insert(calls)
      .values({
        workspaceId: ctx.workspaceId,
        numberId,
        direction: 'inbound',
        remote: `+33199${randomInt(1e5, 1e6)}`,
        room: `in-${randomUUID()}`,
        remoteIdentity: 'caller',
        startedAt: ago(3600),
        ...values,
      })
      .returning();
    if (row!.status !== 'ended') rooms.set(row!.room, ['caller']);
    return row!;
  }
  /** A conversation being recorded, or so the database says. */
  const talking = () =>
    makeCall({ status: 'in_progress', capture: 'recording', agentId: ctx.memberId, answeredAt: ago(60) });

  /** A file on the disk, its row, and what LiveKit knows of it unless `status` is null. */
  async function recording(
    call: typeof calls.$inferSelect,
    status: EgressStatus | null,
    values: Partial<typeof recordings.$inferInsert> = {},
  ) {
    const file = `recordings/${randomUUID()}.mp3`;
    await writeFile(join(dir, file), SOUND);
    const egressId = `EG_${randomUUID()}`;
    const [row] = await db
      .insert(recordings)
      .values({ callId: call.id, kind: 'call', file, egressId, createdAt: ago(60), ...values })
      .returning();
    const output = { case: 'file' as const, value: new EncodedFileOutput({ filepath: join(dir, file) }) };
    const times = { startedAt: BigInt(Date.now() - 60_000) * 1_000_000n, duration: 30_000_000_000n };
    const info = new EgressInfo({
      egressId,
      roomName: call.room,
      status: status ?? EGRESS_COMPLETE,
      request: { case: 'roomComposite', value: new RoomCompositeEgressRequest({ output }) },
      fileResults: [new FileInfo({ ...times, size: BigInt(SOUND.length) })],
    });
    if (status !== null) egresses.push(info);
    const read = async () => (await db.select().from(recordings).where(eq(recordings.id, row!.id)))[0];
    return { info, read, onDisk: () => existsSync(join(dir, file)) };
  }
  const read = async (id: string) => (await db.select().from(calls).where(eq(calls.id, id)))[0]!;

  // ---------------------------------------------------------------- The regular check

  it('leaves alone a call that arrives during the check, and closes the room of one that is over', async () => {
    const over = await makeCall({ status: 'ended', room: `${INBOUND_PREFIX}${randomUUID()}` });
    rooms.set(over.room, ['caller']);
    let arrived: typeof over | undefined;
    meanwhile = async () => {
      arrived = await makeCall({ room: `${INBOUND_PREFIX}${randomUUID()}`, startedAt: new Date() });
    };
    await engine.reconcile();
    expect(deleteRoom.mock.calls).toEqual([[over.room]]);
    expect((await read(arrived!.id)).status).toBe('ringing');
  });

  // ---------------------------------------------------------------- The end of a file

  it('keeps a recording whose end is told twice while it is being finished', async () => {
    const { info, read, onDisk } = await recording(await makeCall({ status: 'ended' }), EGRESS_COMPLETE);
    const recorder = makeRecorder();
    const first = recorder.finish(info);
    await wait(5);
    const done = await Promise.all([first, recorder.finish(info), recorder.finish(info)]);
    expect(done.filter(Boolean), 'one message, one webhook').toHaveLength(1);
    expect(await recorder.finish(info)).toBeNull();
    // Two processes, for a moment, when the API is replaced.
    const other = await recording(await makeCall({ status: 'ended' }), EGRESS_COMPLETE);
    await Promise.all([makeRecorder().finish(other.info), makeRecorder().finish(other.info)]);
    for (const r of [{ read, onDisk }, other]) {
      expect((await r.read())!.status).toBe('ready');
      expect(r.onDisk()).toBe(true);
    }
  });

  it('cuts the greeting out of a voicemail once, whatever happens', async () => {
    const trim = vi.spyOn(storage, 'trimStart').mockImplementation(async (file) => {
      await writeFile(join(dir, file), SOUND.subarray(0, -8000));
    });
    const call = await makeCall({ status: 'ended', outcome: 'voicemail' });
    const values = { kind: 'voicemail' as const, speechAt: ago(50) };
    const { info, read } = await recording(call, EGRESS_COMPLETE, values);
    await makeRecorder().finish(info);
    const { durationMs } = (await read())!;
    // The API stopped between the cut and the end.
    await db.delete(schema.transcripts).where(eq(schema.transcripts.callId, call.id));
    await db.update(recordings).set({ status: 'recording' }).where(eq(recordings.egressId, info.egressId));
    await makeRecorder().finish(info);
    expect(trim).toHaveBeenCalledTimes(1);
    expect(await read()).toMatchObject({ status: 'ready', durationMs });
    trim.mockRestore();
  });

  it('deletes the file of a call erased while it was being finished', async () => {
    const call = await makeCall({ status: 'ended' });
    const { info, onDisk } = await recording(call, EGRESS_COMPLETE);
    const { withLocal } = storage;
    // Reading the size of the file comes after its row was found, and before it is saved.
    const measuring = vi.spyOn(storage, 'withLocal').mockImplementationOnce(async (file, work) => {
      await db.delete(recordings).where(eq(recordings.callId, call.id));
      return withLocal.call(storage, file, work) as never;
    });
    expect(await makeRecorder().finish(info)).toBeNull();
    expect(measuring).toHaveBeenCalled();
    expect(onDisk()).toBe(false);
    measuring.mockRestore();
  });

  it('deletes a file that LiveKit closed after its call was erased, but not one that it only fails to name', async () => {
    const call = await makeCall({ status: 'ended' });
    const nameless = await recording(call, EGRESS_COMPLETE, { egressId: null });
    expect(await makeRecorder().finish(nameless.info)).toBeNull();
    expect(nameless.onDisk()).toBe(true);
    await db.delete(recordings).where(eq(recordings.callId, call.id));
    expect(await makeRecorder().finish(nameless.info)).toBeNull();
    expect(nameless.onDisk()).toBe(false);
  });

  it('asks LiveKit about the files whose end it never heard of', async () => {
    const ended = await makeCall({ status: 'ended', outcome: 'voicemail' });
    const message = await recording(ended, EGRESS_COMPLETE, { kind: 'voicemail', speechAt: ago(55) });
    const lost = await makeCall({ status: 'ended', outcome: 'voicemail' });
    const forgotten = await recording(lost, null, { kind: 'voicemail' });
    const nameless = await recording(ended, EGRESS_COMPLETE, { egressId: null });
    const running = await recording(await talking(), EGRESS_ACTIVE);
    const recent = await recording(ended, null, { createdAt: ago(5) });
    vi.spyOn(storage, 'trimStart').mockResolvedValueOnce();
    await engine.finishLostRecordings();
    const statuses = [message, forgotten, nameless, running, recent].map(
      async (r) => (await r.read())?.status,
    );
    expect(await Promise.all(statuses)).toEqual(['ready', 'failed', 'ready', 'recording', 'recording']);
    expect(emit.mock.calls).toEqual([['voicemail.received', ended.id]]);
    expect((await read(lost.id)).outcome).toBe('missed');
    await db.delete(recordings).where(eq(recordings.callId, ended.id));
  });

  it('goes on recording when the old file was found closed during the call', async () => {
    const call = await talking();
    await recording(call, EGRESS_COMPLETE);
    await engine.finishLostRecordings();
    expect(startEgress).toHaveBeenCalledTimes(1);
    const rows = await db.select().from(recordings).where(eq(recordings.callId, call.id));
    expect(rows.map((r) => r.status).sort()).toEqual(['ready', 'recording']);
    await engine.finishLostRecordings();
    expect(startEgress).toHaveBeenCalledTimes(1);
  });

  // ---------------------------------------------------------------- One call, one recording

  /** Two parts of a call: 30 seconds, 10 seconds of hold, then 20 seconds. */
  async function inParts(values: Partial<typeof calls.$inferInsert> = {}) {
    const call = await makeCall({ status: 'ended', capture: 'recording', endedAt: ago(0), ...values });
    const ready = { status: 'ready' as const, separated: true };
    const parts = [
      await recording(call, null, { ...ready, startedAt: ago(60), durationMs: 30_000 }),
      await recording(call, null, { ...ready, startedAt: ago(20), durationMs: 20_000 }),
    ];
    const rows = () => db.select().from(recordings).where(eq(recordings.callId, call.id));
    for (const { id } of await rows()) {
      const { workspaceId } = ctx;
      await db.insert(schema.transcripts).values({ recordingId: id, callId: call.id, workspaceId });
    }
    return { call, parts, rows };
  }

  it('makes one recording of a call that was on hold', async () => {
    const { call, parts, rows } = await inParts();
    await whole.join(call.id);
    const [one, ...others] = await rows();
    expect(others).toEqual([]);
    expect(one).toMatchObject({ status: 'ready', separated: true, sizeBytes: 5 });
    expect(Math.abs(one!.durationMs - 60_000)).toBeLessThan(50);
    const [[from, to]] = one!.gaps as [[number, number]];
    expect([from, Math.round(to / 100)]).toEqual([30_000, 400]);
    expect(existsSync(join(dir, one!.file))).toBe(true);
    expect(parts.map((p) => p.onDisk())).toEqual([false, false]);
    const words = await db.select().from(schema.transcripts).where(eq(schema.transcripts.callId, call.id));
    expect(words).toMatchObject([{ recordingId: one!.id, status: 'pending' }]);
  });

  it('makes it one too when the call ends while its recording is paused', async () => {
    const { call, rows } = await inParts({
      ...{ status: 'in_progress', capture: 'paused', endedAt: null },
      ...{ agentId: ctx.memberId, answeredAt: ago(60) },
    });
    await whole.join(call.id);
    expect(await rows(), 'not before the end').toHaveLength(2);
    await engine.hangup(ctx, call.id);
    await vi.waitFor(async () => expect(await rows()).toMatchObject([{ status: 'ready', sizeBytes: 5 }]));
  });

  it('leaves the parts alone when they are quoted, kept for a dispute, or cannot be joined', async () => {
    const quoted = await inParts();
    const { transcripts } = schema;
    await db.update(transcripts).set({ status: 'done' }).where(eq(transcripts.callId, quoted.call.id));
    const kept = await inParts({ holdUntil: ago(-3600), holdReason: 'Claim' });
    const broken = await inParts();
    for (const { call } of [quoted, kept]) await whole.join(call.id);
    vi.mocked(joinSounds).mockRejectedValueOnce(new Error('no ffmpeg'));
    await whole.join(broken.call.id);
    for (const { parts, rows } of [quoted, kept, broken]) {
      expect((await rows()).map((r) => r.status)).toEqual(['ready', 'ready']);
      expect(parts.map((p) => p.onDisk())).toEqual([true, true]);
    }
  });

  it('does not write down a part that is about to be joined, but does when joining fails', async () => {
    const { transcripts } = schema;
    const { workspaceId } = ctx;
    await db.insert(schema.privacySettings).values({ workspaceId, transcription: true });
    await db.update(schema.numbers).set({ analyseCalls: true }).where(eq(schema.numbers.id, numberId));
    const add = vi.fn(async (_step: string, _id: string) => {});
    let run = async (_id: string) => {};
    const handle = (_: string, _n: number, work: typeof run) => {
      run = work;
    };
    const pipeline = { add, handle };
    const speech = { route: async () => ({ route: { model: 'test' } }), hear: async () => [] };
    const settings = { onResume: () => {} };
    const words = new Transcripts(
      db,
      storage,
      speech as unknown as Speech,
      settings as unknown as AiSettings,
      pipeline as unknown as Pipeline,
      { changed: () => {} } as unknown as Realtime,
      whole,
    );
    await words.onApplicationBootstrap();
    words.onApplicationShutdown();
    const statuses = async (callId: string) =>
      (await db.select().from(transcripts).where(eq(transcripts.callId, callId))).map((t) => t.status);

    // The queue is quicker than the joining: before it, then in the middle of it.
    for (const begun of [false, true]) {
      const { call, rows } = await inParts();
      const [part] = await rows();
      let joining = Promise.resolve();
      if (begun) {
        await new Promise<void>((started) => {
          vi.mocked(joinSounds).mockImplementationOnce(async (_parts, _ms, _music, to) => {
            started();
            await wait(200);
            await writeFile(to, 'whole');
          });
          joining = whole.join(call.id);
        });
      }
      add.mockClear();
      await run(part!.id);
      await joining;
      const [one, ...others] = await rows();
      expect(others, begun ? 'during the joining' : 'before the joining').toEqual([]);
      expect(await statuses(call.id)).toEqual(['pending']);
      expect(add.mock.calls, 'the whole is next').toEqual([['transcribe', one!.id]]);
      await run(one!.id);
      expect(await statuses(call.id)).toEqual(['done']);
    }

    const broken = await inParts();
    vi.mocked(joinSounds).mockRejectedValueOnce(new Error('no ffmpeg'));
    const [part] = await broken.rows();
    await run(part!.id);
    expect(await broken.rows()).toHaveLength(2);
    expect((await statuses(broken.call.id)).sort()).toEqual(['done', 'pending']);
  });

  it('keeps nothing of a call refused while its parts were being joined', async () => {
    const { call, rows } = await inParts();
    let file = '';
    vi.mocked(joinSounds).mockImplementationOnce(async (_parts, _ms, _music, to) => {
      file = to;
      await writeFile(to, 'whole');
      await engine.refuseRecording({ ...ctx, role: 'owner' } as Context, call.id);
    });
    await whole.join(call.id);
    expect(await rows()).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });

  it('puts the music where they waited, down to the moment when they hung up', async () => {
    const number = await db.query.numbers.findFirst();
    const call = await makeCall({
      ...{ status: 'in_progress', capture: 'recording', agentId: ctx.memberId, answeredAt: ago(60) },
      ...{ onHold: true, onHoldSince: ago(20), onHoldCount: 1, numberId: number?.id ?? null },
    });
    const { workspaceId } = ctx;
    await recording(call, null, { status: 'ready', separated: true, startedAt: ago(60), durationMs: 40_500 });
    await db.insert(callEvents).values({ callId: call.id, type: 'hold', createdAt: ago(20) });
    vi.mocked(joinSounds).mockClear();
    await engine.participantLeft(call.room, call.remoteIdentity, true);
    expect(await read(call.id)).toMatchObject({ workspaceId, leftOnHold: true });
    const rows = () => db.select().from(recordings).where(eq(recordings.callId, call.id));
    await vi.waitFor(async () => expect((await rows())[0]!.gaps).toHaveLength(1));
    const [[from, to]] = (await rows())[0]!.gaps as [[number, number]];
    expect([from, Math.round(to / 1000)]).toEqual([40_500, 60]);
    const [, , music] = vi.mocked(joinSounds).mock.calls[0]!;
    expect(music).toMatchObject([{ path: null, fromMs: 40_500, toMs: to }]);
    expect(Math.round(music[0]!.skipMs / 100)).toBe(5);
    // Nothing is left to add.
    await whole.join(call.id);
    expect(joinSounds).toHaveBeenCalledTimes(1);
  });

  it('counts the time on hold, a transfer included, until the end of the call', async () => {
    const call = await talking();
    await engine.hold(ctx, call.id, true);
    expect(await read(call.id)).toMatchObject({ onHold: true, onHoldCount: 1, onHoldMs: 0 });
    await db
      .update(calls)
      .set({ onHoldSince: ago(5) })
      .where(eq(calls.id, call.id));
    await engine.hold(ctx, call.id, false);
    const after = await read(call.id);
    expect(after.onHoldSince).toBeNull();
    expect(Math.round(after.onHoldMs / 1000)).toBe(5);
    await engine.hold(ctx, call.id, true);
    await db
      .update(calls)
      .set({ onHoldSince: ago(3) })
      .where(eq(calls.id, call.id));
    await engine.hangup(ctx, call.id);
    const over = await read(call.id);
    expect(over, 'we hung up, not them').toMatchObject({
      onHoldSince: null,
      onHoldCount: 2,
      leftOnHold: false,
    });
    expect(Math.round(over.onHoldMs / 1000)).toBe(8);
  });

  // ---------------------------------------------------------------- A recorder we do not know

  it.each(['recording', 'failed'] as const)('pausing stops an unknown recorder (%s)', async (status) => {
    const call = await talking();
    const { info, read } = await recording(call, EGRESS_ACTIVE, { egressId: null, status });
    await engine.pauseRecording(ctx, call.id, true);
    expect(stopEgress.mock.calls).toEqual([[info.egressId]]);
    expect(await read()).toMatchObject({ egressId: info.egressId, status: 'recording' });
  });

  it('refusing stops an unknown recorder, and its file goes as soon as it is closed', async () => {
    const call = await talking();
    const { info, read, onDisk } = await recording(call, EGRESS_ACTIVE, { egressId: null, status: 'failed' });
    await engine.refuseRecording(ctx, call.id);
    expect(stopEgress.mock.calls).toEqual([[info.egressId]]);
    info.status = EGRESS_COMPLETE;
    await engine.finishLostRecordings();
    expect([await read(), onDisk()]).toEqual([undefined, false]);
  });

  it('a call that must not be recorded is not, even by an unknown recorder', async () => {
    const call = await talking();
    await db.update(calls).set({ capture: 'paused' }).where(eq(calls.id, call.id));
    const { info } = await recording(call, EGRESS_ACTIVE, { egressId: null });
    await engine.reconcile();
    expect(stopEgress.mock.calls).toEqual([[info.egressId]]);
  });

  it('says so when it cannot know whether something still records', async () => {
    const call = await talking();
    await recording(call, EGRESS_ACTIVE, { egressId: null });
    stopEgress.mockRejectedValueOnce(new Error('no answer'));
    await expect(engine.pauseRecording(ctx, call.id, true)).rejects.toThrow('The recorder did not answer');
  });

  // ---------------------------------------------------------------- Timers and orders

  const started = (callId: string, createdAt: Date) =>
    db.insert(callEvents).values({ callId, type: 'started', createdAt });

  it('"Ring me" rings one person at once, without a notice, and nobody after them', async () => {
    const call = await makeCall();
    tester.mockResolvedValueOnce(ctx.memberId);
    await engine.reconcile();
    const rings = () => db.select().from(callRings).where(eq(callRings.callId, call.id));
    expect(await rings()).toMatchObject([{ memberId: ctx.memberId, state: 'ringing' }]);
    expect(await read(call.id)).toMatchObject({ mediaPhase: null, capture: 'none' });
    await engine.reconcile();
    expect(await rings(), 'the housekeeping leaves it alone').toHaveLength(1);
    await engine.decline(ctx, call.id);
    expect(await read(call.id)).toMatchObject({ mediaPhase: 'voicemail', missedReason: 'timeout' });
    expect(await rings()).toHaveLength(1);
  });

  it('welcomes a caller again when the API stopped just after the call arrived', async () => {
    const call = await makeCall();
    await engine.reconcile();
    expect(await read(call.id)).toMatchObject({ mediaPhase: 'notice', capture: 'eligible' });
    expect(play).toHaveBeenCalledTimes(1);
    const events = await db.select().from(callEvents).where(eq(callEvents.callId, call.id));
    expect(events.map((e) => e.type)).toEqual(['started']);
    // The notice has just begun, however old the call is.
    await engine.reconcile();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('goes on without the notice when nobody told that it was over', async () => {
    const call = await makeCall({ mediaPhase: 'notice', mediaVersion: 'lost', capture: 'eligible' });
    await started(call.id, ago(60));
    await engine.reconcile();
    // Nobody is online: the call went through the queue, to the voicemail.
    expect(await read(call.id)).toMatchObject({ capture: 'none', mediaPhase: 'voicemail' });
  });

  it('sends a waiting call to the voicemail when its timer is lost', async () => {
    const waiting = await makeCall({ queueDeadline: ago(30) });
    const patient = await makeCall({ queueDeadline: ago(-30) });
    await engine.reconcile();
    expect(await read(waiting.id)).toMatchObject({ mediaPhase: 'voicemail', missedReason: 'timeout' });
    expect(await read(patient.id)).toMatchObject({ mediaPhase: null, status: 'ringing' });
  });

  it('takes the call back when the timer of a blind transfer is lost', async () => {
    const call = await makeCall({ status: 'in_progress', onHold: true, answeredAt: ago(60) });
    const { memberId } = ctx;
    const transfer = { callId: call.id, fromId: memberId, toId: memberId, mode: 'blind' as const };
    await db.insert(schema.callTransfers).values(transfer);
    const ring = { callId: call.id, memberId, kind: 'transfer' as const, expiresAt: ago(20) };
    await db.insert(callRings).values(ring);
    await engine.reconcile();
    const live = and(eq(callRings.callId, call.id), eq(callRings.state, 'ringing'));
    expect(await db.select().from(callRings).where(live)).toMatchObject([{ kind: 'transfer_return' }]);
  });

  it('a late timer does not start the greeting again', async () => {
    const call = await makeCall({ status: 'in_progress', onHold: true, answeredAt: ago(60) });
    const { memberId } = ctx;
    const ring = { callId: call.id, memberId, kind: 'transfer_return' as const, expiresAt: ago(-25) };
    await db.insert(callRings).values(ring);
    await engine.decline(ctx, call.id);
    expect(await read(call.id)).toMatchObject({ mediaPhase: 'voicemail', status: 'in_progress' });
    const timer = { type: 'ring' as const, callId: call.id };
    await (engine as unknown as { onTimer(t: typeof timer): Promise<void> }).onTimer(timer);
    expect(play).toHaveBeenCalledTimes(1);
    expect(await db.select().from(recordings).where(eq(recordings.callId, call.id))).toHaveLength(1);
  });
});
