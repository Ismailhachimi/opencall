import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../common/config.js';
import { Ai } from './ai.js';
import { Budget } from './budget.js';
import { Models } from './models.js';
import { ModelRouter } from './router.js';
import { AiSettings } from './settings.js';
import { SoundRefused, Speech } from './speech.js';
import { Voices } from './voices.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('models and keys, on a real database', () => {
  const { db, pool } = createDb(url ?? 'postgres://nowhere');
  /** Stands for every service. `down`: what it answers instead. */
  let down: [number, unknown] | null = null;
  let asked: string[] = [];
  const server = createServer(async (req, res) => {
    for await (const _ of req);
    asked.push(req.url!.split('?')[0]!);
    const answers: Record<string, unknown> = {
      '/v1/models': { data: [], has_more: false },
      '/v2/voices': { voices: [{ voice_id: 'v1', name: 'Léa', labels: { language: 'fr' } }] },
      '/v1/speech-to-text': { text: 'Bonjour', language_code: 'fra', words: [] },
      '/v1/text-to-speech/v1': 'sound',
    };
    const [status, body] = down ?? [answers[asked.at(-1)!] ? 200 : 404, answers[asked.at(-1)!] ?? {}];
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  const made: string[] = [];
  let folder: string;
  let file: string;
  let settings: AiSettings;
  let models: Models;
  let speech: Speech;
  let voices: Voices;
  let router: ModelRouter;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'models-'));
    file = join(folder, 'a.flac');
    await writeFile(file, 'x');
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const here = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const config = loadConfig({
      APP_URL: 'http://localhost',
      DATABASE_URL: url!,
      REDIS_URL: 'redis://x',
      APP_SECRET: 'x'.repeat(40),
      LIVEKIT_URL: 'http://x',
      LIVEKIT_API_KEY: 'k',
      LIVEKIT_API_SECRET: 'x'.repeat(40),
      ANTHROPIC_API_URL: here,
      OPENAI_API_URL: `${here}/v1`,
      MISTRAL_API_URL: `${here}/v1`,
      ELEVENLABS_API_URL: here,
    });
    const budget = new Budget(db, config);
    settings = new AiSettings(db);
    router = new ModelRouter(db, config);
    speech = new Speech(router, budget, settings);
    voices = new Voices(config, router, budget, settings);
    models = new Models(
      db,
      config,
      router,
      settings,
      budget,
      new Ai(router, settings, budget),
      speech,
      voices,
    );
  });
  afterAll(async () => {
    for (const id of made) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, id));
    await pool.end();
    server.close();
    await rm(folder, { recursive: true });
  });
  const organization = async () => {
    const values = { name: 'Test', country: 'FR', timezone: 'Europe/Paris' };
    const [row] = await db.insert(schema.workspaces).values(values).returning();
    made.push(row!.id);
    down = null;
    asked = [];
    return row!.id;
  };
  const key = { key: 'a-key-for-tests' };
  const listen = async (id: string, seconds = 60) => {
    const { route } = (await speech.route(id))!;
    return speech.hear(route, { workspaceId: id, callId: null }, [{ file, seconds }]);
  };

  it('keeps a key only when the service takes it, and never shows it', async () => {
    const id = await organization();
    down = [401, { error: { message: 'invalid' } }];
    expect(await models.saveKey(id, 'anthropic', key)).toEqual({ ok: false, reason: 'key' });
    expect((await models.view(id)).services).toEqual([]);
    down = [503, {}];
    expect(await models.saveKey(id, 'openai', key)).toEqual({ ok: false, reason: 'unavailable' });
    down = null;
    expect(await models.saveKey(id, 'elevenlabs', key)).toEqual({ ok: true, reason: null });
    const view = await models.view(id);
    expect(view.services).toMatchObject([{ service: 'elevenlabs', problem: null }]);
    expect(view.tasks.speech.now).toMatchObject({ service: 'elevenlabs', model: 'scribe_v3' });
    expect(view.tasks.summary.now).toBeNull();
    expect(JSON.stringify(view)).not.toContain(key.key);
    const [row] = await db.select().from(schema.aiKeys).where(eq(schema.aiKeys.workspaceId, id));
    expect(row!.secret).not.toContain(key.key);
    const other = await organization();
    expect((await models.view(other)).services, 'another organization').toEqual([]);
  });

  it('does not carry a key to another address', async () => {
    const id = await organization();
    await models.saveKey(id, 'openai', key);
    await expect(models.saveKey(id, 'openai', { baseUrl: 'https://example.com/v1' })).rejects.toThrow(
      'A key is needed',
    );
    await expect(
      models.saveKey(id, 'custom', {
        ...key,
        baseUrl: 'https://127.0.0.1',
        model: 'm',
        price: { input: 1, output: 1 },
      }),
    ).rejects.toThrow('private network');
  });

  it('stops one service, lets the others work, and starts again once repaired', async () => {
    const id = await organization();
    await models.saveKey(id, 'elevenlabs', key);
    await models.saveKey(id, 'anthropic', key);
    let woken = 0;
    settings.onResume((w) => {
      if (w === id) woken++;
    });
    down = [401, { detail: { status: 'invalid_api_key' } }];
    await expect(listen(id)).rejects.toMatchObject({ reason: 'paused' });
    expect((await router.route(id, 'speech'))!.problem).toBe('key');
    expect((await router.route(id, 'voice'))!.problem).toBe('key');
    expect((await router.route(id, 'summary'))!.problem).toBeNull();
    asked = [];
    await expect(listen(id), 'not asked again').rejects.toMatchObject({ reason: 'paused' });
    expect(asked).toEqual([]);
    down = null;
    await models.saveKey(id, 'elevenlabs', key);
    expect(woken).toBe(1);
    expect(await listen(id)).toHaveLength(1);
  });

  it('a wrong model stops one task only, and a wrong sound none', async () => {
    const id = await organization();
    await models.saveKey(id, 'elevenlabs', key);
    down = [400, { detail: { code: 'unsupported_model' } }];
    await expect(listen(id)).rejects.toMatchObject({ reason: 'paused' });
    expect((await router.route(id, 'speech'))!.problem).toBe('model');
    expect((await router.route(id, 'voice'))!.problem).toBeNull();
    await models.choose(id, 'speech', { service: 'elevenlabs', model: 'scribe_v2' });
    expect(await router.route(id, 'speech')).toMatchObject({ problem: null, model: 'scribe_v2' });
    down = [400, { detail: { code: 'invalid_audio' } }];
    await expect(listen(id)).rejects.toBeInstanceOf(SoundRefused);
    expect((await router.route(id, 'speech'))!.problem).toBeNull();
  });

  it('counts sound and voice in the limit of the month', async () => {
    const id = await organization();
    await models.saveKey(id, 'elevenlabs', key);
    await settings.update(id, { monthlyLimitUsd: 0.05 });
    // Two minutes at $0.20 an hour.
    await listen(id, 120);
    await voices.say(id, 'x'.repeat(100), 'fr');
    const { own, voice } = await models.view(id);
    expect(own.byTask.speech).toBeCloseTo(0.0067, 3);
    expect(own.byTask.voice).toBeCloseTo(0.008, 4);
    expect(voice, 'chosen once, and kept').toEqual({ id: 'v1', name: 'Léa' });
    await expect(listen(id, 3600)).rejects.toMatchObject({ reason: 'limit' });
    await expect(voices.say(id, 'x'.repeat(600), 'fr')).rejects.toMatchObject({
      response: { reason: 'limit' },
    });
    down = [500, {}];
    const before = own.spentUsd;
    await expect(voices.say(id, 'bonjour', 'fr')).rejects.toThrow();
    expect((await models.view(id)).own.spentUsd, 'refused, so not paid').toBeCloseTo(before, 6);
  });

  it('checks a choice, and forgets it with the key it needs', async () => {
    const id = await organization();
    const claude = { service: 'anthropic' as const };
    await expect(models.choose(id, 'summary', claude)).rejects.toThrow('Connect this service first');
    await models.saveKey(id, 'anthropic', key);
    await expect(models.choose(id, 'voice', claude)).rejects.toThrow('cannot do it');
    const next = { ...claude, model: 'claude-next' };
    await expect(models.choose(id, 'summary', next)).rejects.toThrow('price');
    await expect(models.choose(id, 'summary', { ...next, price: { minute: 1 } })).rejects.toThrow('price');
    await models.choose(id, 'summary', { ...next, price: { input: 1, output: 2 } });
    expect((await models.view(id)).tasks.summary).toMatchObject({
      now: { model: 'claude-next', price: { input: 1, output: 2 } },
      recommended: { model: 'claude-haiku-5-5' },
      chosen: true,
    });
    await models.removeKey(id, 'anthropic');
    expect((await models.view(id)).tasks.summary).toEqual({ now: null, recommended: null, chosen: false });
  });
});
