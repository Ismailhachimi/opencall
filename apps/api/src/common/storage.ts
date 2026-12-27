import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createWriteStream, renameSync, statSync, unlinkSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { promisify } from 'node:util';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CONFIG, type Config } from './config.js';
import { S3 } from './s3.js';

const run = promisify(execFile);
const RECORDINGS = 'recordings';
/** Copies for the time of a job. */
const TEMPORARY = 'tmp';
/** One empty file per recording that S3 has not deleted yet. */
const DELETING = 'deleting';
const missing = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

/**
 * Files on the volume shared by the API, the media worker and the recorder. Paths are relative to it.
 *
 * With S3, recordings are still written on the volume first, and leave it once S3 has them (`RecordingMover`). So a
 * recording is on the volume or in S3, the volume has the last word, and S3 being down never loses anything.
 */
@Injectable()
export class Storage {
  private readonly log = new Logger(Storage.name);
  private readonly s3: S3 | null;

  constructor(@Inject(CONFIG) private readonly config: Pick<Config, 'STORAGE_DIR' | 's3'>) {
    this.s3 = config.s3 && new S3(config.s3);
  }

  get hasS3() {
    return !!this.s3;
  }

  path(file: string): string {
    const full = normalize(join(this.config.STORAGE_DIR, file));
    if (!full.startsWith(normalize(this.config.STORAGE_DIR) + sep)) throw new Error('Path escapes storage');
    return full;
  }

  /** Gives a readable path on this machine, wherever the file is kept. It may be gone after `use` ends. */
  async withLocal<T>(file: string, use: (path: string) => Promise<T>): Promise<T> {
    const s3 = this.remoteFor(file);
    if (!s3) return use(this.path(file));
    // Always a copy: the original may leave for S3 while `use` reads it.
    const copy = await this.temporary(file);
    try {
      await copyFile(this.path(file), copy).catch(async (error) => {
        if (!missing(error)) throw error;
        const found = await s3.get(file);
        if (found.status !== 200) throw new Error(`${file} is neither on the disk nor in S3`);
        await pipeline(Readable.fromWeb(found.body as ReadableStream), createWriteStream(copy));
      });
      return await use(copy);
    } finally {
      await rm(copy, { force: true });
    }
  }

  /** Replaces a file by a changed copy, wherever it is kept. `change` reads the first path and writes the second. */
  async rewrite(file: string, change: (from: string, to: string) => Promise<unknown>): Promise<void> {
    const path = this.path(file);
    const out = await this.temporary(file);
    await mkdir(dirname(path), { recursive: true });
    try {
      await this.withLocal(file, (from) => change(from, out));
      // Somebody may have deleted it in the meantime: it must not come back.
      // In one step, so that `send` cannot delete the new file thinking it is the old one.
      if (await this.exists(file)) renameSync(out, path);
    } finally {
      await rm(out, { force: true });
    }
  }

  /** Makes a new file of several others, wherever they are kept. It takes its name once it is complete. */
  async combine(files: string[], to: string, make: (from: string[], to: string) => Promise<unknown>) {
    const path = this.path(to);
    const out = await this.temporary(to);
    await mkdir(dirname(path), { recursive: true });
    const read = async (left: string[], paths: string[]): Promise<unknown> =>
      left.length
        ? this.withLocal(left[0]!, (local) => read(left.slice(1), [...paths, local]))
        : make(paths, out);
    try {
      await read(files, []);
      renameSync(out, path);
    } finally {
      await rm(out, { force: true });
    }
  }

  /** A free name of the same kind, on the same disk so that it can be renamed. Cleared when the API starts. */
  private async temporary(file: string): Promise<string> {
    await mkdir(this.path(TEMPORARY), { recursive: true, mode: 0o700 });
    return this.path(join(TEMPORARY, `${randomUUID()}${extname(file)}`));
  }

  private async exists(file: string): Promise<boolean> {
    const here = await stat(this.path(file)).then(
      () => true,
      () => false,
    );
    const s3 = this.remoteFor(file);
    if (here || !s3) return here;
    const found = await s3.get(file, 'bytes=0-0');
    if (!found.bodyUsed) await found.body?.cancel();
    return found.status !== 404;
  }

  /** Sends a recording to a browser. Answers range requests, which audio players need to seek. */
  async serve(file: string, req: Request, res: Response): Promise<void> {
    const error = await new Promise<NodeJS.ErrnoException | undefined>((done) =>
      res.sendFile(this.path(file), { dotfiles: 'deny', cacheControl: false }, (e) => done(e)),
    );
    // Headers are sent: either all went well or the listener left.
    if (!error || res.headersSent || error.code === 'ECONNABORTED') return;
    if (!missing(error)) throw error;
    const s3 = this.remoteFor(file);
    if (!s3) throw new NotFoundException();

    const range = /^bytes=(\d+-\d*|-\d+)$/.exec(req.headers.range ?? '')?.[0];
    const found = await s3.get(file, range).catch((e) => {
      this.log.error(`Could not read ${file} from S3: ${e.message}`);
      throw new ServiceUnavailableException('The storage of recordings does not answer, try again later');
    });
    if (found.status === 404) throw new NotFoundException();
    res.status(found.status).type(extname(file)).setHeader('Accept-Ranges', 'bytes');
    for (const name of ['Content-Length', 'Content-Range']) {
      const value = found.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (found.status === 416 || req.method === 'HEAD') {
      if (!found.bodyUsed) await found.body?.cancel();
      // The length of the error message, which we do not pass on.
      if (found.status === 416) res.removeHeader('Content-Length');
      res.end();
      return;
    }
    // Fails when the listener leaves or S3 stops in the middle. The player then asks for the rest.
    await pipeline(Readable.fromWeb(found.body as ReadableStream), res).catch(() => res.destroy());
  }

  /**
   * Deletes for good. When S3 does not answer, the order stays on the disk and is carried out later: callers may
   * forget the file as soon as this returns.
   */
  async remove(files: string | string[]): Promise<void> {
    const inS3: string[] = [];
    for (const file of [files].flat()) {
      if (this.remoteFor(file)) {
        // Before anything else: if we stop here, `finishRemovals` goes on.
        await mkdir(this.path(DELETING), { recursive: true, mode: 0o700 });
        await writeFile(this.order(file), '');
        inS3.push(file);
      }
      await rm(this.path(file), { force: true });
    }
    await this.removeFromS3(inS3);
  }

  /** Deletions that S3 has not confirmed yet. */
  async finishRemovals(): Promise<void> {
    const orders = await readdir(this.path(DELETING)).catch(() => []);
    await this.removeFromS3(orders.map(decodeURIComponent));
  }

  private order = (file: string) => this.path(join(DELETING, encodeURIComponent(file)));

  private async removeFromS3(files: string[]) {
    for (let i = 0; i < files.length; i += 10) {
      try {
        await Promise.all(
          files.slice(i, i + 10).map(async (file) => {
            await this.s3?.delete(file);
            await rm(this.order(file), { force: true });
          }),
        );
      } catch (error) {
        this.log.warn(`S3 did not delete ${files.length - i} recordings, to be tried again: ${error}`);
        return;
      }
    }
  }

  /** Recordings on the disk, finished or not. */
  async recordingsHere(): Promise<string[]> {
    const root = this.path(RECORDINGS);
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
    return entries
      .filter((e) => e.isFile())
      .map((e) => join(RECORDINGS, relative(root, join(e.parentPath, e.name))));
  }

  /** Moves a finished recording to S3. Its file leaves the disk only after S3 has checked and accepted it. */
  async send(file: string, signal?: AbortSignal): Promise<void> {
    const path = this.path(file);
    const before = await stat(path).catch(() => null);
    if (!before || !this.s3) return;
    const error = await this.s3.put(file, path, signal).then(
      () => null,
      (e: Error) => e,
    );
    // No `await` between looking and deleting: `rewrite` could put a new file in between.
    const now = statSync(path, { throwIfNoEntry: false });
    // Deleted while it was leaving: S3 may have received it after the order to delete it.
    if (!now) return this.remove(file);
    if (error) throw error;
    if (now.ino === before.ino && now.mtimeMs === before.mtimeMs && now.size === before.size)
      unlinkSync(path);
  }

  /** Deleting must be real, because of the law: a bucket with versioning only hides what we delete. */
  async checkVersioning(): Promise<void> {
    try {
      if (await this.s3?.keepsVersions())
        this.log.error('The S3 bucket keeps old versions, so deleted recordings remain. Turn versioning off');
    } catch (error) {
      this.log.warn(`Could not check that the S3 bucket has no versioning, look at your provider: ${error}`);
    }
  }

  /** Copies left by a crash. Only when the API starts: nobody uses them. */
  async clearTemporary(): Promise<void> {
    await rm(this.path(TEMPORARY), { recursive: true, force: true });
  }

  /** Greetings stay on the volume: the media worker plays them from there. */
  private remoteFor(file: string): S3 | null {
    return file.startsWith(`${RECORDINGS}/`) ? this.s3 : null;
  }

  /** Converts any audio to what the media worker plays: 48 kHz mono 16-bit WAV at speech loudness. */
  async savePrompt(audio: Buffer, file: string): Promise<{ durationMs: number }> {
    const target = this.path(file);
    await mkdir(dirname(target), { recursive: true });
    const source = `${target}.src`;
    await writeFile(source, audio);
    try {
      const input = ['-protocol_whitelist', 'file', '-i', source, '-t', '180', '-map', '0:a:0'];
      const output = ['-af', 'loudnorm=I=-18:TP=-2', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le'];
      await run('ffmpeg', ['-y', '-v', 'error', ...input, ...output, '-f', 'wav', target], {
        timeout: 30_000,
      });
    } catch {
      throw new BadRequestException('This file is not audio we can read');
    } finally {
      await rm(source, { force: true });
    }
    const bytes = (await readFile(target)).length;
    return { durationMs: Math.round((bytes - 44) / 96) };
  }

  /** Cuts the beginning of an MP3 in place. Frames are copied as they are: no quality loss, 26 ms precision. */
  async trimStart(file: string, ms: number): Promise<void> {
    await this.rewrite(file, (from, to) =>
      run('ffmpeg', ['-y', '-v', 'error', '-ss', (ms / 1000).toFixed(3), '-i', from, '-c', 'copy', to], {
        timeout: 60_000,
      }),
    );
  }
}
