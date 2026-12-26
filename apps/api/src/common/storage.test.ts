import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Logger } from '@nestjs/common';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Storage } from './storage.js';

const FILE = 'recordings/w1/call.mp3';
const servers: Server[] = [];
let dir: string;

/** S3 in 30 lines: enough to break it on purpose. The real one, Garage, is in tests/e2e/storage.spec.ts */
class FakeS3 {
  objects = new Map<string, Buffer>();
  down = false;
  versioned = false;
  /** Runs when a file has been received, before the answer. */
  onPut = async () => {};

  async start() {
    return listen(
      createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const key = decodeURIComponent(req.url!.replace('/bucket/', ''));
        const signed = req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=key/');
        if (this.down || !signed) return res.writeHead(this.down ? 503 : 403).end();
        if (req.method === 'PUT') {
          this.objects.set(key, Buffer.concat(chunks));
          await this.onPut();
          return res.writeHead(200).end();
        }
        if (key.startsWith('/bucket?versioning'))
          return res.end(`<X>${this.versioned ? '<Status>Enabled</Status>' : ''}</X>`);
        if (req.method === 'DELETE') {
          this.objects.delete(key);
          return res.writeHead(204).end();
        }
        const body = this.objects.get(key);
        if (!body) return res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        if (!range) return res.writeHead(200, { 'Content-Length': body.length }).end(body);
        if (Number(range[1]) >= body.length)
          return res.writeHead(416, { 'Content-Range': `bytes */${body.length}` }).end('<Error/>');
        const part = body.subarray(Number(range[1]), range[2] ? Number(range[2]) + 1 : undefined);
        const last = Number(range[1]) + part.length - 1;
        res.writeHead(206, { 'Content-Range': `bytes ${range[1]}-${last}/${body.length}` }).end(part);
      }),
    );
  }
}

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const at = (file: string) => join(dir, file);
const write = (file: string, content: string) => {
  mkdirSync(dirname(at(file)), { recursive: true });
  writeFileSync(at(file), content);
};
const orders = () => (existsSync(at('deleting')) ? readdirSync(at('deleting')) : []);
/** A browser asking our API for the recording. */
async function play(storage: Storage, range?: string) {
  const app = express();
  app.get('/', (req, res, next) => void storage.serve(FILE, req, res).catch(next));
  app.use(((error, _req, res, _next) => {
    res.status(error.getStatus?.() ?? 500).end();
  }) as express.ErrorRequestHandler);
  return fetch(await listen(createServer(app)), { headers: range ? { Range: range } : {} });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'storage-'));
});
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  rmSync(dir, { recursive: true });
});

it('without S3 everything stays on the disk', async () => {
  const storage = new Storage({ STORAGE_DIR: dir, s3: null });
  write(FILE, 'sound');
  await storage.send(FILE);
  expect(await storage.withLocal(FILE, async (path) => path)).toBe(at(FILE));
  expect((await play(storage, 'bytes=1-2')).status).toBe(206);
  await storage.remove(FILE);
  expect(existsSync(at(FILE))).toBe(false);
  expect((await play(storage)).status).toBe(404);
  expect(orders()).toEqual([]);
});
it('never leaves its folder', () => {
  const storage = new Storage({ STORAGE_DIR: dir, s3: null });
  expect(() => storage.path('recordings/../../etc/passwd')).toThrow(/escapes/);
});

describe('with S3', () => {
  let s3: FakeS3;
  let storage: Storage;
  beforeEach(async () => {
    s3 = new FakeS3();
    const options = { region: 'r', bucket: 'bucket', accessKeyId: 'key', secretAccessKey: 'secret' };
    storage = new Storage({ STORAGE_DIR: dir, s3: { endpoint: await s3.start(), ...options } });
    write(FILE, '0123456789');
  });

  it('sends a recording, plays it, gives it to a job, deletes it', async () => {
    expect(await storage.recordingsHere()).toEqual([FILE]);
    expect(await (await play(storage, 'bytes=2-4')).text()).toBe('234');
    await storage.send(FILE);
    expect(existsSync(at(FILE))).toBe(false);

    const part = await play(storage, 'bytes=2-4');
    expect([part.status, await part.text()]).toEqual([206, '234']);
    expect(part.headers.get('content-range')).toBe('bytes 2-4/10');
    expect(part.headers.get('content-type')).toBe('audio/mpeg');
    const whole = await play(storage);
    expect([whole.status, await whole.text()]).toEqual([200, '0123456789']);
    expect((await play(storage, 'bytes=50-')).status).toBe(416);
    // Not a range we understand: the whole file, as the standard allows.
    expect((await play(storage, 'bytes=0-1,4-5')).status).toBe(200);

    let copy = '';
    const read = await storage.withLocal(FILE, async (path) => {
      copy = path;
      return readFileSync(path, 'utf8');
    });
    expect([read, existsSync(copy)]).toEqual(['0123456789', false]);

    await storage.remove(FILE);
    expect([s3.objects.size, orders()]).toEqual([0, []]);
    expect((await play(storage)).status).toBe(404);
  });

  it('S3 is down: the recording waits on the disk and still plays', async () => {
    s3.down = true;
    await expect(storage.send(FILE)).rejects.toThrow('503');
    expect(await (await play(storage)).text()).toBe('0123456789');
    s3.down = false;
    await storage.send(FILE);
    expect(s3.objects.get(FILE)?.toString()).toBe('0123456789');
    s3.down = true;
    expect((await play(storage)).status).toBe(503);
  });

  it('S3 is down: a deletion is remembered and done later', async () => {
    await storage.send(FILE);
    s3.down = true;
    await storage.remove(FILE);
    expect(orders()).toHaveLength(1);
    s3.down = false;
    await storage.finishRemovals();
    expect([s3.objects.size, orders()]).toEqual([0, []]);
  });

  it('a recording deleted while it leaves does not stay in S3', async () => {
    s3.onPut = async () => rmSync(at(FILE));
    await storage.send(FILE);
    expect([s3.objects.size, orders()]).toEqual([0, []]);
  });

  it('a recording changed while it leaves is sent again', async () => {
    s3.onPut = () => storage.rewrite(FILE, async (_, to) => writeFileSync(to, 'silenced'));
    await storage.send(FILE);
    expect(await (await play(storage)).text()).toBe('silenced');
    s3.onPut = async () => {};
    await storage.send(FILE);
    expect(s3.objects.get(FILE)?.toString()).toBe('silenced');
    expect(existsSync(at(FILE))).toBe(false);
  });

  it('changes a recording that is already in S3, unless it is deleted in the meantime', async () => {
    await storage.send(FILE);
    await storage.rewrite(FILE, async (from, to) => writeFileSync(to, `${readFileSync(from)}!`));
    expect(await (await play(storage)).text()).toBe('0123456789!');
    await storage.send(FILE);
    await storage.rewrite(FILE, async (_, to) => {
      writeFileSync(to, 'back');
      await storage.remove(FILE);
    });
    expect([await storage.recordingsHere(), s3.objects.size]).toEqual([[], 0]);
  });

  it('says so when the bucket would keep what we delete', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await storage.checkVersioning();
    expect(error).not.toHaveBeenCalled();
    s3.versioned = true;
    await storage.checkVersioning();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('versioning'));
    error.mockRestore();
  });

  it('greetings stay on the disk, where the media worker plays them', async () => {
    write('prompts/n1/welcome.wav', 'hello');
    expect(await storage.withLocal('prompts/n1/welcome.wav', async (path) => path)).toBe(
      at('prompts/n1/welcome.wav'),
    );
    await storage.remove('prompts/n1/welcome.wav');
    expect(existsSync(at('prompts/n1/welcome.wav'))).toBe(false);
  });
});
