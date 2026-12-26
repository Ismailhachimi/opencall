import { Readable } from 'node:stream';
import type { Stage } from '@opencall/contracts';
import { isPrivateAddress, request } from '@opencall/contracts/net';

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
