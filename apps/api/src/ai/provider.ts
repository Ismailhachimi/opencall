import type { z } from 'zod';
import type { Usage } from './prices.js';

export interface ProviderRequest {
  model: string;
  system: { text: string; cache?: boolean }[];
  /** Words of strangers. Each provider carries them in the place it trusts least. */
  untrusted?: string;
  user: string;
  schema: z.ZodType;
  maxTokens: number;
  effort: 'low' | 'medium' | 'high';
  timeoutMs: number;
}
export interface ProviderReply {
  stop: 'done' | 'too_long' | 'refused' | 'invalid';
  text: string;
  model: string;
  usage: Usage;
}
export type Provider = (request: ProviderRequest) => Promise<ProviderReply>;

/**
 * Only a person can fix it, so asking again is useless.
 * key: refused. model: does not exist for this key. credit: nothing left at the provider, or its limit is reached.
 * retention: this model keeps data 30 days and the account forbids it. address: private or impossible.
 */
export type PauseReason = 'key' | 'model' | 'credit' | 'retention' | 'address';

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly fix: PauseReason | null,
    /** The same request may work later. */
    readonly again: boolean,
    /** No answer came: the provider may still have worked, and may bill it. */
    readonly maybeBilled = false,
  ) {
    super(message);
  }
}

/** What an HTTP status means, for every provider. The body never reaches a screen: it could come from anywhere. */
export function fromStatus(status: number, detail: string): ProviderError {
  const message = `HTTP ${status} ${detail.slice(0, 300)}`;
  // Never followed: a redirect could lead to our own network.
  if (status >= 300 && status < 400) return new ProviderError(message, 'address', false);
  if (status === 401 || status === 403) return new ProviderError(message, 'key', false);
  if (status === 404) return new ProviderError(message, 'model', false);
  if (status === 402 || /insufficient_quota|enforced_spend_limit_reached/.test(detail)) {
    return new ProviderError(message, 'credit', false);
  }
  // Two causes have no code of their own: Anthropic answers them with a plain 400.
  if (status === 400 && /usage limits|credit balance/i.test(detail)) {
    return new ProviderError(message, 'credit', false);
  }
  if (status === 400 && /data retention/i.test(detail)) return new ProviderError(message, 'retention', false);
  return new ProviderError(
    message,
    null,
    status === 408 || status === 409 || status === 429 || status >= 500,
  );
}

const NEVER_SENT =
  /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|CERT|SSL/;
export function fromNetwork(error: unknown): ProviderError {
  const chain: string[] = [];
  for (let e = error as Error & { code?: string }; e; e = e.cause as typeof e) {
    chain.push(`${e.code ?? ''} ${e.message ?? e}`.trim());
  }
  const message = chain.join(' < ');
  return new ProviderError(message, null, true, !NEVER_SENT.test(message));
}

/** For the providers that speak plain HTTP. */
export async function post(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
): Promise<string> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    throw fromNetwork(error);
  }
  if (!response.ok) throw fromStatus(response.status, text);
  return text;
}
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('The answer is not JSON', null, true, true);
  }
}
