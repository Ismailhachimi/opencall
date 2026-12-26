import { Worker } from 'node:worker_threads';
import { UnprocessableEntityException } from '@nestjs/common';
import type { Converted, Job } from './convert.worker.js';

const TIMEOUT_MS = 30_000;
const file = import.meta.url.endsWith('.ts') ? './convert.worker.ts' : './convert.worker.js';
let last: Promise<unknown> = Promise.resolve();

/** Turns a file or a web page into Markdown. One at a time on this server: reading a file can take a whole core. */
export function convert(job: Job): Promise<Converted> {
  const next = last.then(() => run(job));
  last = next.catch(() => {});
  return next;
}

function run(job: Job): Promise<Converted> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(file, import.meta.url), {
      workerData: job,
      env: {},
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    const refuse = (message: string) => reject(new UnprocessableEntityException(message));
    const timer = setTimeout(() => {
      void worker.terminate();
      refuse('This file takes too long to read');
    }, TIMEOUT_MS);
    worker.once('message', (value: Converted) => {
      resolve(value);
      void worker.terminate();
    });
    worker.once('error', () => refuse('This file cannot be read'));
    worker.once('exit', () => {
      clearTimeout(timer);
      refuse('This file cannot be read');
    });
  });
}
