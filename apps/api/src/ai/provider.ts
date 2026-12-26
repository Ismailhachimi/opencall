import { pipeline, Readable, Transform } from 'node:stream';
import type { ModelProblem } from '@opencall/contracts';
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

/** Why a request to a service failed, whatever the service and the task. */
export class ProviderError extends Error {
  constructor(
    message: string,
    /** Only a person can repair it, so asking again is useless. */
    readonly fix: ModelProblem | null,
    /** The same request may work later. */
    readonly again: boolean,
    /** No answer came: the provider may still have worked, and may bill it. */
    readonly maybeBilled = false,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

/** What each service writes when only a person can help. Some use a status that says something else. */
const SAID: [RegExp, ModelProblem][] = [
  [/missing[ _]permissions?|insufficient[ _]permissions|missing scopes/i, 'permission'],
  [/insufficient_quota|enforced_spend_limit_reached|quota_exceeded|insufficient_credits/, 'credit'],
  [/paid_plan_required|subscription_required|feature_not_available/, 'plan'],
  [/model_not_found|invalid_model|unsupported_model|model_access_denied|model_id_does_not_exist/, 'model'],
];

/** What an HTTP status means, for every service. The body never reaches a screen: it could come from anywhere. */
export function fromStatus(status: number, detail: string): ProviderError {
  const message = `HTTP ${status} ${detail.slice(0, 300)}`;
  const fix = (reason: ModelProblem) => new ProviderError(message, reason, false, false, status);
  // Never followed: a redirect could lead to our own network.
  if (status >= 300 && status < 400) return fix('address');
  const said = status < 500 && SAID.find(([words]) => words.test(detail));
  if (said) return fix(said[1]);
  if (status === 401 || status === 403) return fix('key');
  if (status === 402) return fix('credit');
  if (status === 404) return fix('model');
  // Two causes have no code of their own: Anthropic answers them with a plain 400.
  if (status === 400 && /usage limits|credit balance/i.test(detail)) return fix('credit');
  if (status === 400 && /data retention/i.test(detail)) return fix('retention');
  const again = status === 408 || status === 409 || status === 429 || status >= 500;
  return new ProviderError(message, null, again, false, status);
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
      body: init.body as string | Uint8Array,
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

interface Call {
  method?: 'GET' | 'POST';
  headers: Record<string, string>;
  /** An object is sent as JSON, a form with its files. */
  body?: object | FormData;
  timeoutMs: number;
}

/** One request to a service that speaks plain HTTP. Any trouble comes out as a `ProviderError`. */
export async function call(fetch: Fetch, url: string, { headers, body, method, timeoutMs }: Call) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    // Written down in one piece: our request needs the length and the mark between the parts.
    const form = body instanceof FormData ? new Response(body) : null;
    const response = await fetch(url, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: {
        ...(body && { 'Content-Type': form?.headers.get('content-type') ?? 'application/json' }),
        ...headers,
      },
      body: form ? new Uint8Array(await form.arrayBuffer()) : body && JSON.stringify(body),
      signal,
    });
    const answer = Buffer.from(await response.arrayBuffer());
    if (!response.ok) throw fromStatus(response.status, answer.toString());
    return answer;
  } catch (error) {
    throw fromNetwork(error);
  }
}
/** The same, for an answer in JSON whose shape is checked. */
export async function callJson<T>(
  fetch: Fetch,
  url: string,
  options: Call,
  schema: z.ZodType<T>,
): Promise<T> {
  const parsed = schema.safeParse(parseJson((await call(fetch, url, options)).toString()));
  if (!parsed.success) throw new ProviderError('Unexpected answer', null, false, true);
  return parsed.data;
}
export const bearer = (key: string | null): Record<string, string> =>
  key ? { Authorization: `Bearer ${key}` } : {};

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('The answer is not JSON', null, true, true);
  }
}
