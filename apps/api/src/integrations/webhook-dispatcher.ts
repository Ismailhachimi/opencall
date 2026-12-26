import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { WebhookEvent } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { Queue, Worker } from 'bullmq';
import { and, eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { CallViews } from '../calls/views.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB, REDIS } from '../common/infra.module.js';

const { webhooks, calls } = schema;

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(net, bits, 'ipv4');
}
PRIVATE.addAddress('::1', 'ipv6');
PRIVATE.addAddress('::', 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6');
PRIVATE.addSubnet('fe80::', 10, 'ipv6');
PRIVATE.addSubnet('fec0::', 10, 'ipv6');
PRIVATE.addSubnet('ff00::', 8, 'ipv6');
// These carry an IPv4 address inside, which a gateway would reach.
PRIVATE.addSubnet('64:ff9b::', 96, 'ipv6');
PRIVATE.addSubnet('2002::', 16, 'ipv6');

export const isPrivateAddress = (ip: string) => {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  return PRIVATE.check(mapped ?? ip, mapped || isIP(ip) === 4 ? 'ipv4' : 'ipv6');
};

/** `X-OpenCall-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` */
export function sign(secret: string, body: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}

type Job =
  | { type: 'event'; event: WebhookEvent; callId: string; at: string }
  | { type: 'send'; webhookId: string; body: string };

/** Sends call events to other tools, with retries for about an hour. */
@Injectable()
export class WebhookDispatcher implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(WebhookDispatcher.name);
  private readonly queue: Queue<Job>;
  private worker?: Worker<Job>;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly config: Config,
    private readonly views: CallViews,
  ) {
    this.queue = new Queue('webhooks', { connection: redis });
  }

  onApplicationBootstrap() {
    this.worker = new Worker<Job>('webhooks', (job) => this.work(job.data), {
      connection: this.redis.duplicate(),
      concurrency: 10,
    });
  }

  /** Fire and forget: a call never waits for a webhook. */
  emit(event: WebhookEvent, callId: string) {
    const job: Job = { type: 'event', event, callId, at: new Date().toISOString() };
    this.queue
      .add('event', job, { removeOnComplete: true, removeOnFail: 100 })
      .catch((e) => this.log.error(e));
  }

  /** Tools that received calls of this person must forget them too. What was still to be sent about them is not. */
  async personErased(workspaceId: string, numbers: string[]) {
    const mine = await this.db.select().from(webhooks).where(eq(webhooks.workspaceId, workspaceId));
    if (!mine.length) return;
    for (const job of await this.queue.getJobs(['delayed', 'wait', 'failed'])) {
      const { data } = job;
      if (data.type !== 'send' || !mine.some((w) => w.id === data.webhookId)) continue;
      // It may have left in the meantime.
      if (numbers.some((n) => data.body.includes(n))) await job.remove().catch(() => undefined);
    }
    const event = 'contact.erased' satisfies WebhookEvent;
    const at = new Date().toISOString();
    await this.deliver(
      mine.filter((w) => w.events.includes(event)),
      { event, at, numbers },
    );
  }

  private async work(job: Job) {
    if (job.type === 'send') return this.send(job.webhookId, job.body);
    const targets = await this.db
      .select({ id: webhooks.id })
      .from(webhooks)
      .innerJoin(calls, eq(calls.workspaceId, webhooks.workspaceId))
      .where(and(eq(calls.id, job.callId), sql`${webhooks.events} ? ${job.event}`));
    if (!targets.length) return;
    const [call] = await this.views.find(eq(calls.id, job.callId), 1);
    await this.deliver(targets, { event: job.event, at: job.at, call });
  }

  private async deliver(targets: { id: string }[], message: object) {
    const body = JSON.stringify(message);
    for (const { id } of targets) {
      const options = {
        attempts: 8,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: 500,
      };
      await this.queue.add('send', { type: 'send', webhookId: id, body }, options);
    }
  }

  private async send(webhookId: string, body: string) {
    const [hook] = await this.db.select().from(webhooks).where(eq(webhooks.id, webhookId));
    if (!hook) return;
    let status: number | null = null;
    let error: string | null = null;
    try {
      await this.assertPublic(hook.url);
      const response = await fetch(hook.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OpenCall-Signature': sign(hook.secret, body) },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
      status = response.status;
      await response.body?.cancel();
      if (!response.ok) error = `HTTP ${status}`;
    } catch (e) {
      error = e instanceof Error ? ((e.cause as Error)?.message ?? e.message) : String(e);
    }
    await this.db
      .update(webhooks)
      .set({ lastStatus: status, lastError: error, lastAt: new Date() })
      .where(eq(webhooks.id, webhookId));
    if (error) throw new Error(error);
  }

  /** Users choose the URL, so it must not lead to our own network. */
  private async assertPublic(url: string) {
    if (this.config.WEBHOOKS_ALLOW_PRIVATE) return;
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    const addresses = await lookup(host, { all: true });
    if (addresses.some((a) => isPrivateAddress(a.address)))
      throw new Error('This address is on a private network');
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue.close();
  }
}
