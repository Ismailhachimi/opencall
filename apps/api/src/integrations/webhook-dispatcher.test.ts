import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebhookDispatcher } from './webhook-dispatcher.js';

// The owner of a name answers a public address to whoever checks it, then ours to whoever connects.
vi.mock('node:dns', async (original) => {
  const real = await original<typeof import('node:dns')>();
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  return { ...real, promises: { ...real.promises, lookup } };
});

let server: Server;
let port: number;
const received: { headers: Record<string, unknown>; body: string }[] = [];
beforeEach(async () => {
  received.length = 0;
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    received.push({ headers: req.headers, body });
    if (req.url === '/moved') return res.writeHead(302, { Location: '/' }).end();
    // More than anybody reads: it must not be waited for.
    res.writeHead(200);
    res.write('x'.repeat(1_000_000));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
});

/** Without Redis nor database: one webhook, and what the dispatcher does with it. */
function dispatcher(url: string, allowPrivate: boolean, call?: object) {
  const saved: object[] = [];
  const queued: { body: string }[] = [];
  const rows = Object.assign(Promise.resolve([{ id: 'h', url, secret: 's' }]), {
    from: () => rows,
    innerJoin: () => rows,
    where: () => rows,
  });
  const it = Object.assign(Object.create(WebhookDispatcher.prototype), {
    db: {
      select: () => rows,
      update: () => ({ set: (values: object) => ({ where: async () => saved.push(values) }) }),
    },
    config: { WEBHOOKS_ALLOW_PRIVATE: allowPrivate },
    views: { find: async () => [call] },
    queue: { add: async (_: string, job: { body: string }) => queued.push(job) },
  });
  return { work: (job: object) => it.work(job), saved, queued };
}
const job = { type: 'send', webhookId: 'h', body: '{"event":"call.ended"}' };

it('a name that changes its address between the check and the connection leads nowhere', async () => {
  const { work, saved } = dispatcher(`http://localhost:${port}/`, false);
  await expect(work(job)).rejects.toThrow('private network');
  expect(received).toHaveLength(0);
  expect(saved).toMatchObject([{ lastStatus: null, lastError: 'This address is on a private network' }]);
});

it('sends the signed message, without reading the answer nor following it elsewhere', async () => {
  const { work, saved } = dispatcher(`http://localhost:${port}/`, true);
  await work(job);
  expect(saved).toMatchObject([{ lastStatus: 200, lastError: null }]);
  expect(received[0]!.body).toBe(job.body);
  expect(received[0]!.headers).toMatchObject({
    'content-type': 'application/json',
    'content-length': '22',
    'x-opencall-signature': expect.stringMatching(/^t=\d+,v1=[0-9a-f]{64}$/),
  });
  const moved = dispatcher(`http://localhost:${port}/moved`, true);
  await expect(moved.work(job)).rejects.toThrow('HTTP 302');
  expect(received).toHaveLength(2);
});

it('keeps the words of a note here', async () => {
  const { work, queued } = dispatcher('', true, { id: 'c', noteCount: 1, why: 'diabetic, will not pay' });
  await work({ type: 'event', event: 'call.ended', callId: 'c', at: '2026-01-05T10:00:00Z' });
  expect(JSON.parse(queued[0]!.body).call).toEqual({ id: 'c', noteCount: 1, why: null, request: null });
});
