import { randomInt, randomUUID } from 'node:crypto';
import type { AssistantReport, MediaEvent, ModelService, VoiceOrder } from '@opencall/contracts';
import { createDb, schema } from '@opencall/db';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ai } from '../ai/ai.js';
import { Budget } from '../ai/budget.js';
import { ModelRouter } from '../ai/router.js';
import { AiSettings } from '../ai/settings.js';
import { Voices } from '../ai/voices.js';
import type { Context } from '../auth/context.js';
import { CallEngine } from '../calls/engine.js';
import type { Media } from '../calls/media.js';
import type { Recorder } from '../calls/recorder.js';
import type { Timer, Timers } from '../calls/timers.js';
import { CallViews } from '../calls/views.js';
import type { Config } from '../common/config.js';
import { seal } from '../common/crypto.js';
import type { LiveKit } from '../common/livekit.js';
import type { Storage } from '../common/storage.js';
import type { WebhookDispatcher } from '../integrations/webhook-dispatcher.js';
import { Gaps } from '../knowledge/gaps.js';
import { Knowledge } from '../knowledge/knowledge.js';
import { Eraser } from '../privacy/eraser.js';
import { PhoneRules } from '../privacy/rules.js';
import { PrivacySettings } from '../privacy/settings.js';
import type { Devices } from '../realtime/devices.js';
import type { Presence } from '../realtime/presence.js';
import type { Realtime } from '../realtime/realtime.js';
import { Callbacks } from '../reports/callbacks.js';
import type { Allowance } from '../telephony/allowance.js';
import type { Telephony } from '../telephony/telephony.service.js';
import type { TestCalls } from '../telephony/test-calls.js';
import { Directory } from '../workspace/directory.js';
import { Assistant } from './assistant.js';
import { AssistantStages, worstOf } from './stages.js';

// Needs an empty database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const { calls, callRequests, aiUsage } = schema;
const NOTHING = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, heardMs: 0, characters: 0 };

/** The real engine and assistant on a real database. The workers that play and talk are played by the test. */
describe.skipIf(!url)('a caller talks with the assistant', () => {
  const { db, pool } = createDb(url!);
  const config = {
    APP_SECRET: 'x'.repeat(40),
    KB_PROMPT_TOKENS: 60_000,
    SPEECH_URL: 'http://stt/v1',
    SPEECH_MODEL: 'none',
    TTS_URL: 'http://tts',
    ANTHROPIC_API_URL: 'http://claude',
    ELEVENLABS_API_URL: 'http://eleven',
    AI_SERVER_MONTHLY_LIMIT_USD: 100,
    AI_MONTHLY_LIMIT_USD: 20,
    ASSISTANT_MAX_CALLS: 1000,
  } as Config;
  let ctx: Context;
  let numberId: string;
  let engine: CallEngine;
  let assistant: Assistant;
  let views: CallViews;
  let callbacks: Callbacks;
  let onTimer: (timer: Timer) => Promise<void>;
  let onMedia: (event: MediaEvent) => Promise<void>;
  const kept = new Map<string, string>();
  const redis = {
    set: async (key: string, value: string) => kept.set(key, value),
    get: async (key: string) => kept.get(key) ?? null,
    del: async (key: string) => kept.delete(key),
    exists: async (key: string) => Number(kept.has(key)),
    publish: async () => 0,
  } as unknown as Redis;
  const budget = new Budget(db, config);
  const settings = new AiSettings(db);
  const stagesWith = (c: Config) => {
    const router = new ModelRouter(db, c);
    return new AssistantStages(router, new Voices(c, router, budget, settings));
  };
  /** Its own key: what the server pays is counted by other tests at the same time. */
  const connect = (service: ModelService) =>
    db.insert(schema.aiKeys).values({
      workspaceId: ctx.workspaceId,
      service,
      secret: seal(config.APP_SECRET, `key of ${service}`),
    });
  const play = vi.fn(async (..._: unknown[]) => {});

  beforeAll(async () => {
    const [workspace] = await db
      .insert(schema.workspaces)
      .values({ name: 'Durand', country: 'FR', timezone: 'Europe/Paris' })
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
        businessHours: {},
        assistant: 'closed',
      })
      .returning();
    numberId = number!.id;
    const greeting = { numberId, kind: 'assistant' as const, source: 'tts' as const, file: 'greeting.wav' };
    await db.insert(schema.prompts).values({ ...greeting, durationMs: 9000 });
    const page = { workspaceId, body: 'Le déplacement coûte 49 euros.' };
    await db.insert(schema.kbDocuments).values([
      { ...page, path: 'tarifs', title: 'Tarifs' },
      { ...page, path: 'marges', title: 'Marges', internal: true },
      { ...page, path: 'methode', title: 'Méthode', kind: 'method' },
    ]);

    await connect('anthropic');

    const realtime = { changed: () => {}, live: () => {}, onPresence: () => {} } as unknown as Realtime;
    const livekit = { rooms: { deleteRoom: async () => {} } } as unknown as LiveKit;
    const rules = new PhoneRules(db, config);
    const gaps = new Gaps(db, realtime);
    const presence = { online: async () => new Set() } as unknown as Presence;
    const directory = new Directory(db, presence);
    views = new CallViews(db, new PrivacySettings(db), rules);
    callbacks = new Callbacks(db, views, directory, realtime, rules);
    assistant = new Assistant(
      db,
      redis,
      config,
      stagesWith(config),
      budget,
      settings,
      new Knowledge(db, config, {} as Ai, gaps),
      gaps,
      rules,
    );
    engine = new CallEngine(
      db,
      config,
      livekit,
      {
        schedule: async () => {},
        start: (handler: typeof onTimer) => {
          onTimer = handler;
        },
      } as unknown as Timers,
      {
        play,
        stop: async () => {},
        listen: (handler: typeof onMedia) => {
          onMedia = handler;
        },
      } as unknown as Media,
      {
        start: async () => {},
        isRecording: async () => false,
        markSpeech: async () => {},
      } as unknown as Recorder,
      realtime,
      presence,
      {} as Devices,
      directory,
      views,
      { emit: () => {} } as unknown as WebhookDispatcher,
      {} as Allowance,
      rules,
      new Eraser(db, {} as Storage),
      {} as Telephony,
      { tester: async () => null } as unknown as TestCalls,
      assistant,
    );
    engine.onApplicationBootstrap();
  });
  beforeEach(() => {
    kept.clear();
    kept.set('voice:alive', 'me');
    play.mockClear();
    config.ASSISTANT_MAX_CALLS = 1000;
  });
  afterAll(async () => {
    if (ctx) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId));
    await pool.end();
  });

  /** Somebody calls while we are closed. */
  async function arrives(remote = `+336${randomInt(1e7, 1e8)}`) {
    const room = `in-${randomUUID()}`;
    const [number] = await db.select().from(schema.numbers).where(eq(schema.numbers.id, numberId));
    await engine.inboundArrived(room, 'caller', {
      'sip.phoneNumber': remote,
      'sip.trunkPhoneNumber': number!.e164,
    });
    const [call] = await db.select().from(calls).where(eq(calls.room, room));
    const { id } = call!;
    kept.set(`voice:owner:${room}`, 'me');
    let seq = 0;
    return {
      id,
      remote,
      room,
      call: async () => (await db.select().from(calls).where(eq(calls.id, id)))[0]!,
      request: async () => (await db.select().from(callRequests).where(eq(callRequests.callId, id)))[0],
      order: () => JSON.parse(kept.get(`voice:order:${room}`) ?? 'null') as VoiceOrder | null,
      /** The media worker has played the greeting. */
      hears: async (event: object = { type: 'no_input', heard: true }) => {
        const [now] = await db.select().from(calls).where(eq(calls.id, id));
        await onMedia({ callId: id, version: now!.mediaVersion!, ...event } as MediaEvent);
      },
      /** The voice worker tells something. */
      tells: async (state: AssistantReport['state'], more: Partial<AssistantReport> = {}) => {
        const [row] = await db.select().from(callRequests).where(eq(callRequests.callId, id));
        const empty = { note: null, danger: false, confirmed: false, unanswered: [], lines: [] };
        const report = { version: row!.version, seq: seq++, state, ...empty, used: NOTHING, ...more };
        await engine.assistantReported(id, report);
      },
    };
  }
  const NOTE = { want: 'fuite sur la chaudière', when: 'jeudi matin', name: 'Mme Martin' };
  const said = [{ who: 'caller' as const, text: 'J’ai une fuite sur ma chaudière', atMs: 1000 }];
  const people = async (remote: string) =>
    (await callbacks.view(ctx, new Date(Date.now() + 1000))).people.find((p) => p.remote === remote);

  it('files the request, and the person stays in the list to call back', async () => {
    const c = await arrives();
    expect(await c.call()).toMatchObject({
      status: 'ringing',
      mediaPhase: 'assistant',
      missedReason: 'out_of_hours',
    });
    expect(c.order()).toMatchObject({ talk: false, caller: 'caller' });
    expect(JSON.stringify([...kept]), 'nothing private in Redis').not.toMatch(/Durand|49 euros|\+336/);
    const context = await assistant.contextOfCall(c.id, c.order()!.version);
    expect(context).toMatchObject({ company: 'Durand', language: 'fr', callerEnds: c.remote.slice(-4) });
    expect(
      context!.pages.map((p) => p.title),
      'neither internal pages nor methods',
    ).toEqual(['Tarifs']);
    expect(await assistant.contextOfCall(c.id, randomUUID())).toBeNull();

    await c.tells('ready');
    expect(c.order()!.talk, 'they are still listening to the greeting').toBe(false);
    await c.hears();
    expect(c.order()!.talk).toBe(true);
    await c.tells('done', {
      note: NOTE,
      confirmed: true,
      lines: said,
      unanswered: ['Réparez-vous les pompes à chaleur ?'],
      used: { ...NOTHING, input: 1000, output: 100 },
    });
    expect(await c.call()).toMatchObject({ status: 'ended', outcome: 'voicemail', answeredAt: null });
    expect(c.order()).toBeNull();
    expect(await people(c.remote)).toMatchObject({
      request: { note: NOTE },
      whyKind: 'request',
      why: NOTE.want,
    });
    const [cost] = await db.select().from(aiUsage).where(eq(aiUsage.callId, c.id));
    expect(cost).toMatchObject({
      purpose: 'assistant',
      costMicros: 150,
      paidByServer: false,
      provider: 'anthropic',
    });
    const { rows } = await db.execute(
      sql`select question from kb_gaps where workspace_id = ${ctx.workspaceId}`,
    );
    expect(rows).toEqual([{ question: 'Réparez-vous les pompes à chaleur ?' }]);
    expect((await views.detail(ctx.workspaceId, c.id))!.talk).toEqual(said);
  });

  it('shows first those who said that somebody may be hurt', async () => {
    const c = await arrives();
    await c.tells('ready');
    await c.hears();
    await c.tells('done', { note: { want: 'odeur de gaz' }, danger: true, lines: said });
    expect((await callbacks.view(ctx, new Date(Date.now() + 1000))).people[0]!.remote).toBe(c.remote);
  });

  it('keeps what was said when they hang up, even if it is told late', async () => {
    const c = await arrives();
    await c.tells('ready');
    await c.hears();
    await engine.participantLeft(c.room, 'caller', true);
    expect(await c.call()).toMatchObject({ status: 'ended', outcome: 'missed' });
    await c.tells('done', { lines: said });
    expect(await c.call()).toMatchObject({ outcome: 'voicemail' });
    expect(await people(c.remote)).toBeTruthy();
    // They hung up during the greeting: an ordinary missed call.
    const silent = await arrives();
    await engine.participantLeft(silent.room, 'caller', true);
    await silent.tells('done');
    expect(await silent.call()).toMatchObject({ outcome: 'missed' });
  });

  it('gives the voicemail when something is wrong, and ignores what comes late', async () => {
    const onVoicemail = { mediaPhase: 'voicemail' };
    const star = await arrives();
    await star.hears({ type: 'digit', digit: '*' });
    expect(await star.call()).toMatchObject(onVoicemail);
    await star.tells('talking', { note: NOTE });
    expect(await star.call()).toMatchObject(onVoicemail);

    const unheard = await arrives();
    await unheard.tells('ready');
    await unheard.hears({ type: 'no_input', heard: false });
    expect(await unheard.call(), 'they were not told that a machine answers').toMatchObject(onVoicemail);

    const asked = await arrives();
    await asked.tells('ready');
    await asked.hears();
    await asked.tells('voicemail');
    expect(await asked.call()).toMatchObject(onVoicemail);

    const late = await arrives();
    await late.hears();
    await onTimer({ type: 'assistant-late', callId: late.id });
    expect(await late.call(), 'the greeting is over and nobody listens').toMatchObject(onVoicemail);

    const dead = await arrives();
    await dead.tells('ready');
    await dead.hears();
    await onTimer({ type: 'assistant-check', callId: dead.id });
    expect(await dead.call()).toMatchObject({ mediaPhase: 'assistant' });
    kept.delete(`voice:owner:${dead.room}`);
    await db
      .update(callRequests)
      .set({ createdAt: new Date(Date.now() - 20_000) })
      .where(eq(callRequests.callId, dead.id));
    await onTimer({ type: 'assistant-check', callId: dead.id });
    expect(await dead.call(), 'its worker is dead').toMatchObject(onVoicemail);

    const old = await arrives();
    await old.tells('ready');
    await old.hears();
    await old.tells('talking', { note: NOTE });
    const { version, seq } = (await old.request())!;
    const more = {
      version,
      state: 'talking' as const,
      danger: false,
      confirmed: false,
      unanswered: [],
      lines: [],
    };
    await engine.assistantReported(old.id, { ...more, seq: seq - 1, note: null, used: NOTHING });
    await engine.assistantReported(old.id, {
      ...more,
      version: randomUUID(),
      seq: 99,
      note: null,
      used: NOTHING,
    });
    expect((await old.request())!.note).toEqual(NOTE);
    await db
      .update(callRequests)
      .set({ talkingAt: new Date(Date.now() - 190_000) })
      .where(eq(callRequests.callId, old.id));
    await onTimer({ type: 'assistant-check', callId: old.id });
    expect(await old.call(), 'too long').toMatchObject(onVoicemail);
    await engine.participantLeft(old.room, 'caller', true);
    expect(await old.call(), 'the request is kept').toMatchObject({ outcome: 'voicemail' });
  });

  it('does not talk without a worker, a place, money, or with those who refused', async () => {
    const plain = async (c: Awaited<ReturnType<typeof arrives>>) => {
      expect(await c.call()).toMatchObject({ mediaPhase: 'voicemail' });
      expect(await c.request()).toBeUndefined();
      expect(await db.select().from(aiUsage).where(eq(aiUsage.callId, c.id)), 'no money kept aside').toEqual(
        [],
      );
    };
    kept.delete('voice:alive');
    await plain(await arrives());
    kept.set('voice:alive', 'me');

    config.ASSISTANT_MAX_CALLS = 0;
    await plain(await arrives());
    config.ASSISTANT_MAX_CALLS = 1000;

    const often = `+336${randomInt(1e7, 1e8)}`;
    for (let i = 0; i < 5; i++) {
      const c = await arrives(often);
      expect(await c.call()).toMatchObject({ mediaPhase: 'assistant' });
      await engine.participantLeft(c.room, 'caller', true);
    }
    await plain(await arrives(often));

    const refused = `+336${randomInt(1e7, 1e8)}`;
    await new PhoneRules(db, config).set(ctx.workspaceId, refused, { neverRecord: true }, null);
    await plain(await arrives(refused));

    await settings.save(ctx.workspaceId, { monthlyLimitMicros: 0 });
    expect(await assistant.view(ctx.workspaceId)).toEqual({
      missing: 'money',
      pages: 1,
      internal: 1,
      left: 0,
    });
    await plain(await arrives());
    await settings.save(ctx.workspaceId, { monthlyLimitMicros: 1_000_000 });
    expect(await assistant.view(ctx.workspaceId)).toMatchObject({ missing: null });
  });

  it('hears, thinks and speaks with whom the organization chose', async () => {
    const { workspaceId } = ctx;
    const nowhere = stagesWith({ ...config, SPEECH_URL: undefined } as Config);
    const names = async (stages = stagesWith(config)) => {
      const found = await stages.of(workspaceId);
      if (typeof found === 'string') return found;
      return Object.values(found.stages).map((s) => `${s.service} ${s.model}`);
    };
    const claude = 'anthropic claude-haiku-5-5';
    expect(await names()).toEqual(['local none', claude, 'local piper']);
    expect(await names(nowhere)).toBe('hearing');

    await connect('mistral');
    expect(await names(nowhere), 'it only writes recordings').toBe('hearing');
    await connect('elevenlabs');
    await settings.save(workspaceId, { voice: { service: 'elevenlabs', id: 'lea', name: 'Léa' } });
    const eleven = ['elevenlabs scribe_v3_live', claude, 'elevenlabs eleven_flash_v2_5'];
    expect(await names(nowhere)).toEqual(eleven);
    expect((await names())[0], 'this server comes first').toBe('local none');

    // Mistral was chosen for what people say: nobody else outside gets it.
    await settings.save(workspaceId, { choices: { speech: { service: 'mistral' } } });
    expect(await names(nowhere)).toBe('hearing');
    await settings.save(workspaceId, { choices: { speech: { service: 'elevenlabs' } } });
    expect(await names()).toEqual(eleven);

    const c = await arrives();
    const kept = () => db.select().from(aiUsage).where(eq(aiUsage.callId, c.id));
    expect((await kept()).map((k) => k.purpose).sort()).toEqual(['assistant', 'speech', 'voice']);
    const context = await assistant.contextOfCall(c.id, c.order()!.version);
    expect(context!.stages.speaking).toMatchObject({ key: 'key of elevenlabs', voices: { fr: 'lea' } });
    await c.tells('ready');
    await c.hears();
    const refused = { step: 'speaking' as const, status: 401, detail: 'invalid_api_key' };
    await c.tells('voicemail', { refused, used: { ...NOTHING, heardMs: 60_000, characters: 1000 } });
    await expect.poll(async () => (await kept()).every((k) => k.settledAt)).toBe(true);
    const real = Object.fromEntries((await kept()).map((k) => [k.purpose, k]));
    expect(real.speech).toMatchObject({ seconds: 60, costMicros: 3667 });
    expect(real.voice).toMatchObject({ characters: 1000, costMicros: 40_000 });
    await expect
      .poll(() => names(), 'a refused key is not asked again')
      .toEqual(['local none', claude, 'local piper']);
    await db.delete(schema.aiKeys).where(sql`workspace_id = ${workspaceId} and service <> 'anthropic'`);
    await settings.save(workspaceId, { choices: {}, voice: null });
  });

  it('keeps enough money for the longest conversation', async () => {
    const found = await stagesWith(config).of(ctx.workspaceId);
    if (typeof found === 'string') throw new Error(found);
    expect(found.paid.map((p) => p.step)).toEqual(['thinking']);
    expect(worstOf(found.paid[0]!)).toBeGreaterThan(5000);
    expect(worstOf(found.paid[0]!)).toBeLessThan(100_000);
  });

  it('starts once when the API stopped in the middle', async () => {
    const c = await arrives();
    await db.delete(callRequests).where(eq(callRequests.callId, c.id));
    play.mockClear();
    await Promise.all([
      onTimer({ type: 'assistant-check', callId: c.id }),
      onTimer({ type: 'assistant-check', callId: c.id }),
    ]);
    expect(await c.call()).toMatchObject({ mediaPhase: 'assistant' });
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('forgets the words with the rest', async () => {
    const c = await arrives();
    await c.tells('ready');
    await c.hears();
    await c.tells('done', { note: NOTE, lines: said });
    await db.transaction((tx) => new Eraser(db, {} as Storage).derived(tx, [c.id]));
    expect(await c.request()).toBeUndefined();
    expect((await people(c.remote))?.request).toBeNull();
  });
});
