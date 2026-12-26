import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { REDIS } from '../common/infra.module.js';

/**
 * Work done after a call, one step after the other:
 * a recording is ready > `transcribe` (id of the recording) > `insight` (id of the call) > `coaching` (id of the call).
 */
export type Step = 'transcribe' | 'insight' | 'coaching';

/**
 * One queue per step, so that slow speech recognition never delays the rest. Postgres is the truth: every step
 * writes its status there, and its owner calls `add` again for the rows left behind when Redis was wiped.
 */
@Injectable()
export class Pipeline implements OnApplicationShutdown {
  private readonly log = new Logger(Pipeline.name);
  private readonly queues = new Map<Step, Queue>();
  private readonly workers: Worker[] = [];

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** `run` gets an id and decides by itself whether there is something to do. A job may come twice. */
  handle(step: Step, concurrency: number, run: (id: string) => Promise<void>) {
    const worker = new Worker(`after-call-${step}`, (job) => run(job.data.id), {
      connection: this.redis.duplicate(),
      concurrency,
    });
    worker.on('failed', (job, error) => this.log.warn(`${step} ${job?.data.id}: ${error.message}`));
    this.workers.push(worker);
  }

  async add(step: Step, id: string, delayMs = 0) {
    await this.queue(step).add(
      step,
      { id },
      {
        // The same work is never waiting twice.
        jobId: id,
        delay: delayMs,
        attempts: 4,
        backoff: { type: 'exponential', delay: 15_000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  private queue(step: Step) {
    let queue = this.queues.get(step);
    if (!queue) {
      queue = new Queue(`after-call-${step}`, { connection: this.redis });
      this.queues.set(step, queue);
    }
    return queue;
  }

  async onApplicationShutdown() {
    await Promise.all(this.workers.map((w) => w.close()));
    await Promise.all([...this.queues.values()].map((q) => q.close()));
  }
}
