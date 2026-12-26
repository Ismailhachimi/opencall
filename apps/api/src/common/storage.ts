import { execFile } from 'node:child_process';
import { existsSync, renameSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from './config.js';

const run = promisify(execFile);

/** Files on the volume shared by the API, the media worker and the recorder. Paths are relative to it. */
@Injectable()
export class Storage {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  path(file: string): string {
    const full = normalize(join(this.config.STORAGE_DIR, file));
    if (!full.startsWith(normalize(this.config.STORAGE_DIR) + sep)) throw new Error('Path escapes storage');
    return full;
  }

  /** Gives a readable path on this machine, wherever the file is kept. It may be gone after `use` ends. */
  async withLocal<T>(file: string, use: (path: string) => Promise<T>): Promise<T> {
    return use(this.path(file));
  }

  /** Replaces a file by a changed copy. `change` reads the first path and writes the second. */
  async rewrite(file: string, change: (from: string, to: string) => Promise<unknown>): Promise<void> {
    const path = this.path(file);
    const out = `${path}.new${extname(file)}`;
    try {
      await change(path, out);
      // Deleted in the meantime: it must not come back.
      if (existsSync(path)) renameSync(out, path);
    } finally {
      await rm(out, { force: true });
    }
  }

  async remove(file: string) {
    await rm(this.path(file), { force: true });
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
    const path = this.path(file);
    const out = `${path}.trim.mp3`;
    const cut = ['-ss', (ms / 1000).toFixed(3), '-i', path, '-c', 'copy', out];
    await run('ffmpeg', ['-y', '-v', 'error', ...cut], { timeout: 60_000 });
    await rename(out, path);
  }
}
