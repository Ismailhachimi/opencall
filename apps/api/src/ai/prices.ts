import type { AiProvider } from '@opencall/contracts';

export interface Usage {
  /** Sent, and neither written to the provider's cache nor read from it. */
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}
/** Dollars per million tokens, which is also millionths of a dollar per token. */
export interface Price {
  input: number;
  output: number;
  cacheWrite?: number;
  cacheRead?: number;
  /** Everything costs this many times more once the request is longer than `over` tokens. */
  long?: { over: number; times: number };
}

/** Read on 2026-12-26: https://platform.claude.com/docs/en/about-claude/pricing */
const KNOWN: Record<string, Price> = {
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    long: { over: 100_000, times: 5 },
  },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-opus-5-6': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};
export const DEFAULT_MODELS = { insight: 'claude-haiku-5-5', coaching: 'claude-opus-5-6' };

/** A model of ours that takes a level of effort. Others may refuse the setting. */
export const takesEffort = (model: string) => model in KNOWN;

export function priceOf(
  provider: AiProvider,
  model: string,
  typed: Record<string, { input: number; output: number }> | null,
): Price | null {
  if (typed?.[model]) return typed[model];
  if (provider === 'ollama') return { input: 0, output: 0 };
  return (provider === 'anthropic' && KNOWN[model]) || null;
}

/** In millionths of a dollar, rounded up. */
export function cost(price: Price, usage: Usage): number {
  const { input, cacheWrite, cacheRead, output } = usage;
  const times = price.long && input + cacheWrite + cacheRead > price.long.over ? price.long.times : 1;
  return Math.ceil(
    times *
      (input * price.input +
        cacheWrite * (price.cacheWrite ?? price.input) +
        cacheRead * (price.cacheRead ?? price.input) +
        output * price.output),
  );
}

/** Estimated high on purpose: French text is about 2.5 characters per token. */
export const roughTokens = (text: string) => Math.ceil(text.length / 2);

/** Why these settings cannot work, or null. The same rule for the server and for an organization. */
export function missingForProvider(s: {
  provider: AiProvider;
  key?: string | null;
  baseUrl?: string | null;
  insightModel?: string | null;
  coachingModel?: string | null;
  prices?: Record<string, { input: number; output: number }> | null;
}): string | null {
  if (s.provider !== 'ollama' && !s.key) return 'A key is needed';
  if (s.provider === 'ollama' && !s.baseUrl) return 'The address of the Ollama server is needed';
  if (s.provider !== 'anthropic' && !s.insightModel) return 'The name of the model is needed';
  const models = [
    s.insightModel || DEFAULT_MODELS.insight,
    s.coachingModel || (s.provider === 'anthropic' ? DEFAULT_MODELS.coaching : null),
  ];
  const unknown = models.find((m) => m && !priceOf(s.provider, m, s.prices ?? null));
  return unknown ? `The price of ${unknown} is needed, to respect the monthly limit` : null;
}
