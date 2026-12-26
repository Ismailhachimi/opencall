import { Readable } from 'node:stream';
import type { AssistantReport, Stage, StageName } from '@opencall/contracts';
import { isPrivateAddress, request } from '@opencall/contracts/net';

/** A service said no. The API knows what each answer means, and whether a person must repair something. */
export class Refused extends Error {
  readonly told: NonNullable<AssistantReport['refused']>;

  constructor(step: StageName, status: number, detail: string) {
    super(`${step}: the service answered ${status}`);
    this.told = { step, status, detail: detail.slice(0, 300) };
  }
}
/** Throws unless the service agreed. */
export async function agreed(step: StageName, answer: Response): Promise<Response> {
  if (answer.ok) return answer;
  throw new Refused(step, answer.status, await answer.text().catch(() => ''));
}

type Send = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<Response>;

/** Never follows a redirection: it could lead to our own network. */
const plain: Send = (url, init) => fetch(url, { ...init, redirect: 'error' });

/** For an address that somebody of an organization typed. The ordinary one keeps its connections, and is faster. */
const careful: Send = async (url, { method, headers, body, signal }) => {
  if (!url.startsWith('https://')) throw new Error('The address must start with https://');
  const answer = await request(new URL(url), isPrivateAddress, { method, headers, body, signal });
  return new Response(Readable.toWeb(answer) as ReadableStream, { status: answer.statusCode });
};
export const safeFetch = (stage: Stage): Send => (stage.publicOnly ? careful : plain);
