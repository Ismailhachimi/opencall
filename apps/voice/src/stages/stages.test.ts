import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Stage } from '@opencall/contracts';
import { afterEach, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { EAR_FRAME, type Sound, toWav } from '../audio/sound.js';
import { Refused } from './fetch.js';
import { hearingOf } from './hearing.js';
import { speakingOf } from './speaking.js';
import { thinkingOf } from './thinking.js';

// The answers are copied from the documentation of each service. No real one was ever asked.
const close: (() => void)[] = [];
afterEach(() => {
  for (const c of close.splice(0)) c();
});
const signal = AbortSignal.timeout(5000);
const used = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, heardMs: 0, characters: 0 });
const sound: Sound = { rate: 24_000, samples: Int16Array.from({ length: 1001 }, (_, i) => i - 500) };

async function service(answer: (body: string, res: ServerResponse, req: IncomingMessage) => void) {
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    answer(body, res, req);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  close.push(() => server.close());
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
const stage = (service: Stage['service'], url: string): Stage => ({
  service,
  url,
  key: 'k',
  model: 'm',
  publicOnly: false,
});
const voices = { fr: 'lea', en: 'lea' };
async function heard(sounds: AsyncIterable<Sound>) {
  const samples: number[] = [];
  for await (const { samples: some } of sounds) samples.push(...some);
  return samples;
}

it('thinks with the requests of OpenAI, and counts what was used', async () => {
  let asked: Record<string, unknown> = {};
  const { url } = await service((body, res) => {
    asked = JSON.parse(body);
    const send = (data: object) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    for (const content of ['SAY Bon', 'jour']) send({ choices: [{ delta: { content } }] });
    send({
      choices: [],
      usage: { prompt_tokens: 100, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 60 } },
    });
    res.end('data: [DONE]\n\n');
  });
  const counted = used();
  const read = async (name: Stage['service']) => {
    let text = '';
    const answer = thinkingOf(stage(name, url), counted).ask('rules', [{ role: 'user', text: 'A' }], signal);
    for await (const piece of answer) text += piece;
    return text;
  };
  expect(await read('mistral')).toBe('SAY Bonjour');
  expect(counted).toMatchObject({ input: 40, cacheRead: 60, output: 40 });
  expect(asked).toHaveProperty('max_tokens');
  expect(asked).not.toHaveProperty('reasoning_effort');
  await read('openai');
  expect(asked).toMatchObject({ max_completion_tokens: 500, reasoning_effort: 'low' });
});

it('says which service refused, and what it answered', async () => {
  const { url } = await service((_, res) => {
    res.writeHead(401).end('{"error":"invalid key"}');
  });
  const wrong = heard(
    speakingOf({ ...stage('elevenlabs', url), voices }, used()).say('Bonjour', 'fr', signal),
  );
  const error = await wrong.catch((e) => e);
  expect(error).toBeInstanceOf(Refused);
  expect(error.told).toEqual({ step: 'speaking', status: 401, detail: '{"error":"invalid key"}' });
});

it('speaks with Mistral and with ElevenLabs, even when a sample is cut in two', async () => {
  const wav = toWav(sound);
  const { url } = await service((body, res, req) => {
    if (req.url === '/audio/speech') {
      expect(JSON.parse(body)).toMatchObject({ voice_id: 'lea', language: 'fr', response_format: 'wav' });
      res.end(JSON.stringify({ audio_data: wav.toString('base64') }));
      return;
    }
    expect(req.url).toBe('/v1/text-to-speech/lea/stream?output_format=pcm_24000');
    expect(req.headers['xi-api-key']).toBe('k');
    const raw = wav.subarray(44);
    res.write(raw.subarray(0, 333));
    setTimeout(() => res.end(raw.subarray(333)), 20);
  });
  for (const name of ['mistral', 'elevenlabs'] as const) {
    const counted = used();
    const said = speakingOf({ ...stage(name, url), voices }, counted).say('Bonjour', 'fr', signal);
    expect(await heard(said), name).toEqual([...sound.samples]);
    expect(counted.characters).toBe(7);
  }
});

it('listens live, and stops when the service refuses', async () => {
  const { server, url } = await service((_, res) => res.end());
  const live = new WebSocketServer({ server });
  close.push(() => live.close());
  let refuses = false;
  live.on('connection', (socket, req) => {
    expect(req.url).toContain('/v1/speech-to-text/realtime?model_id=m&audio_format=pcm_16000');
    expect(req.headers['xi-api-key']).toBe('k');
    if (refuses) return socket.send(JSON.stringify({ message_type: 'quota_exceeded', error: 'No credit' }));
    let bytes = 0;
    socket.on('message', (data) => {
      const { audio_base_64, commit } = JSON.parse(String(data));
      bytes += Buffer.from(audio_base_64, 'base64').length;
      if (commit)
        socket.send(JSON.stringify({ message_type: 'committed_transcript', text: `${bytes} bytes ` }));
    });
  });
  const counted = used();
  const ear = hearingOf(stage('elevenlabs', url), counted);
  // Until the socket is open, nothing can be sent.
  expect(await ear.text(signal)).toBe('');
  for (let i = 0; i < 10; i++) ear.push(new Int16Array(EAR_FRAME), true);
  expect(await ear.text(signal)).toBe('10240 bytes');
  ear.begin([]);
  for (let i = 0; i < 10; i++) ear.push(new Int16Array(EAR_FRAME), true);
  expect(await ear.text(signal), 'the sentence before is over').toBe('20480 bytes');
  expect(counted.heardMs).toBe(640);
  ear.close();

  refuses = true;
  const refused = hearingOf(stage('elevenlabs', url), used());
  const error = await refused.text(signal).then(
    () => new Promise((r) => setTimeout(r, 50)).then(() => refused.text(signal).catch((e) => e)),
    (e) => e,
  );
  expect(error).toBeInstanceOf(Refused);
  expect(error.told).toMatchObject({ step: 'hearing', detail: 'quota_exceeded' });
});
