import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { anywhere } from '../common/private-address.js';
import { check } from './check.js';
import { safeFetch } from './provider.js';
import type { Route } from './router.js';
import { SPEECH_SERVICES } from './speech-services.js';
import { VOICE_SERVICES } from './voice-services.js';

let server: Server | undefined;
let folder: string;
let file: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'services-'));
  file = join(folder, 'call.flac');
  await writeFile(file, 'the sound of a call');
});
afterAll(() => rm(folder, { recursive: true }));
afterEach(() => void server?.close());

interface Asked {
  url: string;
  headers: Record<string, unknown>;
  body: string;
}
/** Answers each path with what the documentation of the service shows. */
async function fake(answers: Record<string, [number, unknown]>) {
  const asked: Asked[] = [];
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    asked.push({ url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString() });
    const [status, body] = answers[req.url!.split('?')[0]!] ?? [404, { detail: 'not found' }];
    res.writeHead(status);
    res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
}
const at = <T extends 'speech' | 'voice'>(task: T, service: Route['service'], baseUrl: string) =>
  ({ task, service, model: 'the-model', key: 'the-key', baseUrl, publicOnly: false }) as Route<T>;
/** The fields of a form, as they left. */
const fields = (body: string) =>
  Object.fromEntries(
    [...body.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/g)].map(([, name, value]) => [name, value]),
  );

describe('sound to text', () => {
  it('ElevenLabs: a time per word, no noises, and the doubtful words', async () => {
    const said = {
      language_code: 'fra',
      language_probability: 0.98,
      text: 'Bonjour Léa (rires)',
      words: [
        { text: 'Bonjour', start: 0.1, end: 0.5, type: 'word', logprob: -0.01 },
        { text: ' ', start: 0.5, end: 0.6, type: 'spacing', logprob: 0 },
        { text: 'Léa', start: 0.6, end: 0.9, type: 'word', logprob: -2 },
        { text: '(rires)', start: 1, end: 2, type: 'audio_event', logprob: 0 },
      ],
    };
    const { url, asked } = await fake({ '/v1/speech-to-text': [200, said] });
    const { answer } = await SPEECH_SERVICES.elevenlabs!.hear(at('speech', 'elevenlabs', url), file);
    expect(answer).toEqual({
      text: said.text,
      language: 'fra',
      words: [
        { text: 'Bonjour', start: 0.1, end: 0.5, unsure: false },
        { text: 'Léa', start: 0.6, end: 0.9, unsure: true },
      ],
    });
    expect(asked[0]!.headers['xi-api-key']).toBe('the-key');
    expect(asked[0]!.body).toContain('the sound of a call');
    expect(fields(asked[0]!.body)).toMatchObject({
      model_id: 'the-model',
      timestamps_granularity: 'word',
      tag_audio_events: 'false',
    });
  });

  it('Mistral: a time per sentence, and never asks for words, which it refuses', async () => {
    const said = {
      model: 'the-model',
      text: 'Thanks for calling.',
      language: null,
      segments: [
        { text: 'Thanks for calling.', start: 0, end: 1.6, speaker_id: null, type: 'transcription_segment' },
      ],
      usage: { prompt_audio_seconds: 2, prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 },
    };
    const { url, asked } = await fake({ '/v1/audio/transcriptions': [200, said] });
    const heard = await SPEECH_SERVICES.mistral!.hear(at('speech', 'mistral', `${url}/v1`), file);
    expect(heard).toMatchObject({ seconds: 2, answer: { segments: [{ start: 0, end: 1.6 }] } });
    expect(asked[0]!.headers.authorization).toBe('Bearer the-key');
    expect(fields(asked[0]!.body)).toEqual({ model: 'the-model', timestamp_granularities: 'segment' });
  });

  it('OpenAI: words without times, so each sentence is sent alone', async () => {
    const said = { text: 'Bonjour ?', languages: [{ code: 'fr' }], usage: { type: 'duration', seconds: 3 } };
    const { url, asked } = await fake({ '/v1/audio/transcriptions': [200, said] });
    const { hear, sentences } = SPEECH_SERVICES.openai!;
    expect(sentences).toBe(true);
    expect(await hear(at('speech', 'openai', `${url}/v1`), file)).toEqual({
      answer: { text: 'Bonjour ?', language: 'fr' },
      seconds: 3,
    });
    expect(fields(asked[0]!.body)).toEqual({ model: 'the-model', response_format: 'json' });
  });

  it('the one of this server, and its copies', async () => {
    const { url, asked } = await fake({ '/v1/audio/transcriptions': [200, { text: 'Hello', words: [] }] });
    await SPEECH_SERVICES.local!.hear(at('speech', 'local', `${url}/v1/`), file);
    expect(asked[0]!.body.match(/timestamp_granularities\[\]/g)).toHaveLength(2);
  });

  it('tells a wrong model from a wrong sound', async () => {
    const wrong = { type: 'invalid_model', message: 'Invalid model: the-model' };
    const { url } = await fake({
      '/v1/audio/transcriptions': [400, wrong],
      '/v1/speech-to-text': [400, { detail: { type: 'validation_error', code: 'invalid_audio' } }],
    });
    await expect(
      SPEECH_SERVICES.mistral!.hear(at('speech', 'mistral', `${url}/v1`), file),
    ).rejects.toMatchObject({ fix: 'model' });
    await expect(
      SPEECH_SERVICES.elevenlabs!.hear(at('speech', 'elevenlabs', url), file),
    ).rejects.toMatchObject({ fix: null, again: false, status: 400 });
  });
});

describe('text to sound', () => {
  const sound = Buffer.from('sound');
  it('ElevenLabs: lists, plays a sample without the key, and speaks', async () => {
    const voice = {
      voice_id: 'v/1',
      name: 'Rachel',
      labels: { language: 'en', accent: 'american', gender: 'female', descriptive: 'calm' },
    };
    const answers: Record<string, [number, unknown]> = {
      '/v2/voices': [200, { voices: [voice], has_more: false, next_page_token: null }],
      '/sample.mp3': [200, sound],
      '/v1/text-to-speech/v%2F1': [200, sound],
    };
    const { url, asked } = await fake(answers);
    answers['/v1/voices/v%2F1'] = [200, { ...voice, preview_url: `${url}/sample.mp3` }];
    const route = at('voice', 'elevenlabs', url);
    const service = VOICE_SERVICES.elevenlabs!;
    expect(await service.list(route)).toEqual([
      { id: 'v/1', name: 'Rachel', language: 'en', about: 'female, american, calm' },
    ]);
    expect(await service.sample(route, 'v/1', safeFetch(anywhere))).toEqual(sound);
    expect(asked.at(-1)!.headers['xi-api-key']).toBeUndefined();
    expect(await service.say(route, 'v/1', 'Bonjour', 'fr')).toEqual(sound);
    expect(JSON.parse(asked.at(-1)!.body)).toEqual({ text: 'Bonjour', model_id: 'the-model' });
  });

  it('Mistral: lists in its second version, speaks in its first', async () => {
    const { url, asked } = await fake({
      '/v2/audio/voices': [
        200,
        {
          data: [{ id: 'voice_592', name: 'Marie', gender: 'female', languages: ['fr'], tags: [] }],
          next_page_token: null,
        },
      ],
      '/v1/audio/voices/voice_592/sample': [200, sound],
      '/v1/audio/speech': [200, { audio_data: sound.toString('base64') }],
    });
    const route = at('voice', 'mistral', `${url}/v1`);
    const service = VOICE_SERVICES.mistral!;
    expect(await service.list(route)).toEqual([
      { id: 'voice_592', name: 'Marie', language: 'fr', about: 'female' },
    ]);
    expect(await service.sample(route, 'voice_592', safeFetch(anywhere))).toEqual(sound);
    expect(await service.say(route, 'voice_592', 'Bonjour', 'fr')).toEqual(sound);
    expect(JSON.parse(asked.at(-1)!.body)).toMatchObject({
      model: 'the-model',
      input: 'Bonjour',
      voice_id: 'voice_592',
      language: 'fr',
      response_format: 'wav',
    });
  });
});

describe('the free check of a key', () => {
  const good = (service: Route['service'], url: string, model: string | null = null) =>
    check({ service, key: 'the-key', baseUrl: url, publicOnly: false }, model);

  it('asks for a list', async () => {
    const { url, asked } = await fake({
      '/v1/models': [200, { data: [] }],
      '/v2/voices': [200, { voices: [] }],
      '/api/tags': [200, { models: [{ name: 'gemma:latest' }] }],
    });
    await good('anthropic', url);
    await good('openai', `${url}/v1`);
    await good('mistral', `${url}/v1`);
    await good('elevenlabs', url);
    await good('ollama', url, 'gemma');
    expect(asked.map((a) => a.url)).toEqual([
      '/v1/models?limit=1',
      '/v1/models',
      '/v1/models',
      '/v2/voices?page_size=1',
      '/v1/user/subscription',
      '/api/tags',
    ]);
    await expect(good('ollama', url, 'other')).rejects.toMatchObject({ fix: 'model' });
  });

  it('knows a wrong key, a missing right, and an empty account', async () => {
    const refused = await fake({
      '/v1/models': [401, { error: { message: 'Incorrect API key provided', code: 'invalid_api_key' } }],
      '/v2/voices': [401, { detail: { status: 'missing_permissions', message: 'voices_read' } }],
    });
    for (const [service, path] of [
      ['anthropic', ''],
      ['openai', '/v1'],
      ['mistral', '/v1'],
    ] as const) {
      await expect(good(service, refused.url + path)).rejects.toMatchObject({ fix: 'key' });
    }
    await expect(good('elevenlabs', refused.url)).rejects.toMatchObject({ fix: 'permission' });
    server!.close();
    const subscription = {
      tier: 'free',
      character_count: 10_000,
      character_limit: 10_000,
      status: 'free',
      can_extend_character_limit: false,
    };
    const limited = await fake({
      '/v1/models': [403, { error: { message: 'Missing scopes: api.model.read' } }],
      '/v2/voices': [200, { voices: [] }],
      '/v1/user/subscription': [200, subscription],
    });
    await expect(good('elevenlabs', limited.url)).rejects.toMatchObject({ fix: 'credit' });
    // It may not read the list, and may still do the work.
    await expect(good('openai', `${limited.url}/v1`)).resolves.toBeUndefined();
  });

  it('never sends a key to a private address that an organization typed', async () => {
    const { url, asked } = await fake({});
    const typed = { service: 'custom' as const, key: 'k', publicOnly: true };
    await expect(check({ ...typed, baseUrl: url }, null)).rejects.toMatchObject({ fix: 'address' });
    const secure = url.replace('http:', 'https:');
    await expect(check({ ...typed, baseUrl: secure }, null)).rejects.toMatchObject({ fix: 'address' });
    expect(asked).toEqual([]);
  });
});
