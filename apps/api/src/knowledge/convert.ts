import { Worker } from 'node:worker_threads';
import { UnprocessableEntityException } from '@nestjs/common';
import type { Converted, Job } from './convert.worker.js';

const TIMEOUT_MS = 30_000;
const MAX_GROWTH = 500 * 1024 * 1024;
const file = import.meta.url.endsWith('.ts') ? './convert.worker.ts' : './convert.worker.js';
let last: Promise<unknown> = Promise.resolve();

/** Turns a file or a web page into Markdown. One at a time on this server: reading a file can take a whole core. */
export function convert(job: Job, maxGrowth = MAX_GROWTH): Promise<Converted> {
  const next = last.then(() => run(job, maxGrowth));
  last = next.catch(() => {});
  return next;
}

function run(job: Job, maxGrowth: number): Promise<Converted> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(file, import.meta.url), {
      workerData: job,
      env: {},
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    let result: Converted | undefined;
    let problem = 'This file cannot be read';
    const stop = (message: string) => {
      problem = message;
      void worker.terminate();
    };
    const timer = setTimeout(() => stop('This file takes too long to read'), TIMEOUT_MS);
    // `resourceLimits` does not count the bytes that a file unpacks. Only the memory of the whole process shows them.
    const before = process.memoryUsage.rss();
    const watch = setInterval(() => {
      if (process.memoryUsage.rss() - before > maxGrowth) stop('This file needs too much memory to be read');
    }, 50);
    worker.once('message', (value: Converted) => {
      result = value;
      void worker.terminate();
    });
    worker.once('error', () => {});
    // The next file waits until the memory of this one is given back.
    worker.once('exit', () => {
      clearTimeout(timer);
      clearInterval(watch);
      if (result) resolve(result);
      else reject(new UnprocessableEntityException(problem));
    });
  });
}
