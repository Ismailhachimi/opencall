import { pipeline, Readable, Transform } from 'node:stream';
import type { z } from 'zod';
import { type Forbidden, PrivateAddressError, request } from '../common/private-address.js';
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

const NEVER_SENT = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|connect ETIMEDOUT|CERT|SSL/;
export function fromNetwork(error: unknown): ProviderError {
  const chain: string[] = [];
  let connected = true;
  for (let e = error as Error & { code?: string }; e; e = e.cause as typeof e) {
    if (e instanceof ProviderError) return e;
    if (e instanceof PrivateAddressError) return new ProviderError(e.message, 'address', false);
    // Node gives one of these when no address of the name accepted a connection.
    if ((e as unknown) instanceof AggregateError) connected = false;
    chain.push(`${e.code ?? ''} ${e.message ?? e}`.trim());
  }
  const message = chain.join(' < ');
  return new ProviderError(message, null, true, connected && !NEVER_SENT.test(message));
}

/** Twice what the longest answer takes when it comes word by word. */
const MAX_BYTES = 10 * 1024 * 1024;

/** An organization chooses the address: neither our network nor our memory may be at its mercy. */
export const safeFetch =
  (forbidden: Forbidden) =>
  async (url: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const answer = await request(new URL(url as string), forbidden, {
      method: init.method,
      // Not compressed: a small answer cannot become a huge one.
      headers: { ...Object.fromEntries(new Headers(init.headers)), 'accept-encoding': 'identity' },
      body: init.body as string,
      signal: init.signal ?? undefined,
    });
    let size = 0;
    const limited = new Transform({
      transform(chunk: Buffer, _, done) {
        size += chunk.length;
        if (size > MAX_BYTES) done(new ProviderError('The answer is too large', null, false, true));
        else done(null, chunk);
      },
    });
    pipeline(answer, limited, () => {});
    const headers = Object.entries(answer.headers).map(([name, value]) => [name, String(value)]);
    const status = answer.statusCode!;
    // A Response refuses to have a body with these.
    const empty = status === 204 || status === 205 || status === 304;
    if (empty) answer.destroy();
    const body = empty ? null : (Readable.toWeb(limited) as ReadableStream);
    return new Response(body, { status, headers: headers as [string, string][] });
  };
export type Fetch = ReturnType<typeof safeFetch>;

/** For the providers that speak plain HTTP. */
export async function post(
  fetch: Fetch,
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
