import { lookup } from 'node:dns';
import { request as http, type IncomingMessage, type RequestOptions } from 'node:http';
import { request as https } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { UnprocessableEntityException } from '@nestjs/common';
import { isPrivateAddress } from '../integrations/webhook-dispatcher.js';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

const refuse = (message: string) => new UnprocessableEntityException(message);
const PRIVATE = 'This address is on a private network';

type Forbidden = (ip: string) => boolean;

/**
 * The connection goes to the very address that was checked. Looking a name up twice, once to check and once to
 * connect, would let its owner answer differently the second time.
 */
const checked =
  (forbidden: Forbidden): LookupFunction =>
  (hostname, options, callback) =>
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0);
      if (addresses.some((a) => forbidden(a.address))) return callback(refuse(PRIVATE), '', 0);
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0]!.address, addresses[0]!.family);
    });

/** Reads one page that a person asked for. People choose the address, so it must not lead to our own network. */
export async function readWebPage(
  address: string,
  forbidden: Forbidden = isPrivateAddress,
): Promise<{ url: string; html: boolean; text: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = new URL(address);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await get(url, forbidden, signal);
      const status = response.statusCode!;
      const next = response.headers.location;
      if (status >= 300 && status < 400 && next) {
        response.destroy();
        const target = URL.parse(next, url);
        if (!target) throw refuse('This page leads to an address we cannot read');
        url = target;
        continue;
      }
      if (status !== 200) {
        response.destroy();
        throw refuse(`This page answered with an error (${status})`);
      }
      const type = response.headers['content-type'] ?? '';
      const html = /^(text\/html|application\/xhtml\+xml)/i.test(type);
      if (!html && !/^text\/(plain|markdown)/i.test(type)) {
        response.destroy();
        throw refuse('This address is not a page of text');
      }
      const bytes = await body(response);
      return { url: url.href, html, text: decode(bytes, type, html) };
    }
    throw refuse('This page redirects too many times');
  } catch (error) {
    if (error instanceof UnprocessableEntityException) throw error;
    throw refuse(signal.aborted ? 'This page takes too long to answer' : 'This page cannot be reached');
  }
}

function get(url: URL, forbidden: Forbidden, signal: AbortSignal): Promise<IncomingMessage> {
  if (!['http:', 'https:'].includes(url.protocol)) throw refuse('Only http and https addresses can be read');
  if (url.username || url.password) throw refuse('Remove the password from this address');
  // An address written as numbers is never looked up, so it is checked here.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && forbidden(host)) throw refuse(PRIVATE);
  const options: RequestOptions = {
    agent: false,
    signal,
    lookup: checked(forbidden),
    // Not compressed: a small answer cannot become a huge one.
    headers: { 'User-Agent': 'OpenCall', Accept: 'text/html, text/plain', 'Accept-Encoding': 'identity' },
  };
  return new Promise((resolve, reject) => {
    (url.protocol === 'https:' ? https : http)(url, options, resolve).on('error', reject).end();
  });
}

async function body(response: IncomingMessage): Promise<Buffer> {
  const encoding = response.headers['content-encoding'];
  if (encoding && encoding !== 'identity') {
    response.destroy();
    throw refuse('This site only sends compressed pages, which we do not read');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > MAX_BYTES) throw refuse('This page is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function decode(bytes: Buffer, type: string, html: boolean): string {
  const declared =
    type.match(/charset="?([\w-]+)/i)?.[1] ??
    (html
      ? bytes
          .subarray(0, 2048)
          .toString('latin1')
          .match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]
      : null);
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
