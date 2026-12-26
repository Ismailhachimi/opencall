import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { REDIS } from '../common/infra.module.js';

export type Timer =
  /** Somebody's ring may have run out. */
  | { type: 'ring'; callId: string }
  /** The agent should be in the room by now. */
  | { type: 'agent-check'; callId: string; memberId: string }
  | { type: 'voicemail-limit'; callId: string }
  /** The notice should be over: the media worker may be down. */
  | { type: 'notice-limit'; callId: string }
  /** The voice worker may be dead, or the conversation too long. Repeated while they talk. */
  | { type: 'assistant-check'; callId: string }
  /** The greeting is over: the assistant should be listening by now. */
  | { type: 'assistant-late'; callId: string }
  /** The pause of somebody after a call may be over. */
  | { type: 'pause'; workspaceId: string; memberId: string };

/** Delayed work that survives a restart of the API. A timer only says "look again": the engine decides. */
@Injectable()
export class Timers implements OnApplicationShutdown {
  private readonly queue: Queue<Timer>;
  private worker?: Worker<Timer>;

  constructor(@Inject(REDIS) private readonly redis: Redis) {
    this.queue = new Queue('timers', { connection: redis });
  }

  start(handler: (timer: Timer) => Promise<void>) {
    this.worker = new Worker<Timer>('timers', (job) => handler(job.data), {
      connection: this.redis.duplicate(),
      concurrency: 20,
    });
  }

  schedule(timer: Timer, at: Date | number) {
    const delay = Math.max(0, typeof at === 'number' ? at : at.getTime() - Date.now()) + 50;
    const options = { delay, removeOnComplete: true, removeOnFail: 100, attempts: 5, backoff: 1000 };
    return this.queue.add(timer.type, timer, options);
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue.close();
  }
}
