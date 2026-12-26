import type { ModelService, ModelTask } from '@opencall/contracts';
import { describe, expect, it } from 'vitest';
import { decide } from './router.js';
import { type Choices, type Connection, type Side, serverModels } from './server-models.js';

const connection = (service: ModelService, more: Partial<Connection> = {}): Connection => ({
  service,
  key: 'k',
  baseUrl: null,
  model: null,
  price: null,
  ...more,
});
const side = (services: (ModelService | Connection)[], choices: Choices = {}): Side => ({
  connections: services.map((s) => (typeof s === 'string' ? connection(s) : s)),
  choices,
});
const NOTHING = side([]);
const HERE = { speech: 'parakeet' };
const NOT_HERE = { speech: null };
const who = (task: ModelTask, own: Side, server = NOTHING, local: { speech: string | null } = NOT_HERE) => {
  const found = decide(task, own, server, local);
  return found && `${found.service} ${found.model}${found.paidBy === 'server' ? ', paid by the server' : ''}`;
};
const everybody = (own: Side, server?: Side, local?: { speech: string | null }) =>
  Object.fromEntries(
    (['speech', 'summary', 'advice', 'voice'] as const).map((task) => [task, who(task, own, server, local)]),
  );
const PIPER = 'local piper, paid by the server';

describe('who does what', () => {
  it('works with one key and nothing else', () => {
    expect(everybody(NOTHING)).toEqual({ speech: null, summary: null, advice: null, voice: PIPER });
    expect(everybody(side(['anthropic']))).toEqual({
      speech: null,
      summary: 'anthropic claude-haiku-5-5',
      advice: 'anthropic claude-opus-5-6',
      voice: PIPER,
    });
    expect(everybody(side(['mistral']))).toEqual({
      speech: 'mistral voxtral-small-transcribe-3-0',
      summary: 'mistral mistral-small-4-0-26-03',
      advice: 'mistral mistral-large-4-0',
      voice: 'mistral voxtral-mini-tts-3-0',
    });
    expect(everybody(side(['openai']))).toEqual({
      speech: 'openai gpt-transcribe',
      summary: 'openai gpt-6-luna',
      advice: 'openai gpt-6.2-sol',
      voice: PIPER,
    });
    expect(everybody(side(['elevenlabs']))).toEqual({
      speech: 'elevenlabs scribe_v3',
      summary: null,
      advice: null,
      voice: 'elevenlabs eleven_multilingual_v2',
    });
  });

  it('puts several keys together in our order, whatever the order they came in', () => {
    expect(everybody(side(['mistral', 'openai', 'elevenlabs', 'anthropic']))).toEqual({
      speech: 'elevenlabs scribe_v3',
      summary: 'anthropic claude-haiku-5-5',
      advice: 'anthropic claude-opus-5-6',
      voice: 'elevenlabs eleven_multilingual_v2',
    });
  });

  it('keeps the sound on this server when it can listen', () => {
    expect(who('speech', side(['elevenlabs']), NOTHING, HERE)).toBe('local parakeet, paid by the server');
    const chosen = side(['elevenlabs'], { speech: { service: 'elevenlabs', model: 'scribe_v2' } });
    expect(who('speech', chosen, NOTHING, HERE)).toBe('elevenlabs scribe_v2');
  });

  it('takes the keys of the server for whoever has none, and never sends texts there behind a key', () => {
    const server = side(['anthropic', 'elevenlabs']);
    expect(everybody(NOTHING, server)).toEqual({
      speech: 'elevenlabs scribe_v3, paid by the server',
      summary: 'anthropic claude-haiku-5-5, paid by the server',
      advice: 'anthropic claude-opus-5-6, paid by the server',
      voice: 'elevenlabs eleven_multilingual_v2, paid by the server',
    });
    const home = connection('ollama', { key: null, baseUrl: 'http://home', model: 'gemma' });
    expect(who('summary', side([home]), server)).toBe('ollama gemma');
    expect(who('advice', side([home]), server), 'a small model gives no advice').toBeNull();
  });

  it('never replaces a choice by another company for what people say', () => {
    const lost = { service: 'mistral' as const, model: 'x', price: { input: 1, output: 1 } };
    const own = side(['anthropic', 'elevenlabs'], {
      summary: lost,
      speech: { service: 'local', model: 'local' },
    });
    expect(who('summary', own)).toBeNull();
    expect(who('speech', own), 'the server stopped listening').toBeNull();
    expect(who('voice', side([], { voice: { service: 'mistral', model: 'x' } }))).toBe(PIPER);
  });

  it('uses a model that we do not know with its price, and not without it', () => {
    const typed = { service: 'anthropic' as const, model: 'claude-next' };
    expect(who('summary', side(['anthropic'], { summary: typed }))).toBeNull();
    const priced = { ...typed, price: { input: 1, output: 2 } };
    expect(decide('summary', side(['anthropic'], { summary: priced }), NOTHING, NOT_HERE)?.price).toEqual({
      input: 1,
      output: 2,
    });
    const other = connection('custom', { baseUrl: 'https://x', model: 'm', price: { input: 1, output: 2 } });
    expect(who('advice', side([other]))).toBe('custom m');
    expect(who('speech', side([other])), 'its speech has to be chosen').toBeNull();
  });
});

describe('the environment of the server', () => {
  const empty = { AI_PRICES: {} } as Parameters<typeof serverModels>[0];
  it('keeps the meaning of the older variables', () => {
    const old = { ...empty, AI_PROVIDER: 'openai' as const, AI_API_KEY: 'k', AI_INSIGHT_MODEL: 'm' };
    const AI_PRICES = { m: { input: 1, output: 2 } };
    const at = (AI_BASE_URL?: string) => serverModels({ ...old, AI_PRICES, AI_BASE_URL });
    expect(at().connections[0]).toMatchObject({ service: 'openai', baseUrl: null });
    expect(at('https://api.mistral.ai/v1').connections[0]!.service).toBe('mistral');
    expect(at('https://models.test/v1').connections[0]!.service).toBe('custom');
    // One model did both tasks.
    expect(everybody(NOTHING, at())).toMatchObject({
      summary: 'openai m, paid by the server',
      advice: 'openai m, paid by the server',
    });
  });
  it('adds a key for each service', () => {
    const c = {
      ...empty,
      AI_PROVIDER: 'anthropic' as const,
      AI_API_KEY: 'a',
      ANTHROPIC_API_KEY: 'b',
      ELEVENLABS_API_KEY: 'c',
    };
    expect(serverModels(c).connections.map((x) => [x.service, x.key])).toEqual([
      ['anthropic', 'a'],
      ['elevenlabs', 'c'],
    ]);
  });
});
