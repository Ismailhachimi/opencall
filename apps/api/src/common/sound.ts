import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { holdMusic } from '@opencall/contracts/music';

const run = promisify(execFile);
const RATE = 16_000;
/** Of the prompts and of our music. */
const MUSIC_RATE = 48_000;
/** Loudness is measured four times a second. */
export const STEP_MS = 250;
const STEP = (RATE * STEP_MS) / 1000;

/** From and to, in milliseconds. */
export type Moment = [number, number];
/** What one channel holds. Both figures go from 0 to 1. */
export interface Side {
  /** Loud parts of the voice: 99.5 % of the samples are below. */
  loud: number;
  /** Mean loudness of each quarter of a second. */
  steps: number[];
}

/** Filters work on frames of up to 24 ms: starts one frame early, so that nothing is left at the beginning. */
const during = (moments: Moment[]) =>
  moments.map(([a, b]) => `between(t,${(a / 1000 - 0.03).toFixed(3)},${(b / 1000).toFixed(3)})`).join('+');
const silence = (moments: Moment[]) => (moments.length ? [`volume=0:enable='${during(moments)}'`] : []);

/** Reads a whole file, whatever its length, without keeping it in memory. */
export async function listen(path: string, silent: Moment[] = []): Promise<[Side, Side]> {
  const filters = ['aformat=channel_layouts=stereo', ...silence(silent)].join(',');
  const ffmpeg = spawn(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-af', filters, '-ar', String(RATE), '-ac', '2', '-f', 's16le', '-'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let complaint = '';
  ffmpeg.stderr.on('data', (chunk) => {
    complaint = (complaint + chunk).slice(-500);
  });
  const closed = new Promise<number | null>((resolve, reject) => {
    ffmpeg.on('error', reject).on('close', resolve);
  });
  closed.catch(() => undefined);

  const sides = [0, 1].map(() => ({ counts: new Uint32Array(32_769), steps: [] as number[], energy: 0 }));
  let frames = 0;
  let rest: Buffer = Buffer.alloc(0);
  const endStep = (length: number) => {
    for (const side of sides) {
      side.steps.push(Math.sqrt(side.energy / length) / 32_768);
      side.energy = 0;
    }
  };
  for await (const chunk of ffmpeg.stdout) {
    const bytes: Buffer = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    const whole = bytes.length - (bytes.length % 4);
    for (let i = 0; i < whole; i += 4) {
      for (let c = 0; c < 2; c++) {
        const value = bytes.readInt16LE(i + 2 * c);
        sides[c]!.counts[Math.abs(value)]!++;
        sides[c]!.energy += value * value;
      }
      if (++frames % STEP === 0) endStep(STEP);
    }
    rest = bytes.subarray(whole);
  }
  if ((await closed) !== 0) throw new Error(`ffmpeg could not read the sound: ${complaint.trim()}`);
  if (frames % STEP) endStep(frames % STEP);
  return sides.map(({ counts, steps }) => {
    let [value, above] = [32_768, counts[32_768]!];
    while (value > 0 && above <= frames * 0.005) above += counts[--value]!;
    return { loud: value / 32_768, steps };
  }) as [Side, Side];
}

/** For the eye: 0 is silence, 100 as loud as it can be. In decibels, because this is how people hear. */
export const toPeaks = (side: Side): number[] =>
  side.steps.map((v) => Math.round(Math.min(1, Math.max(0, 1 + (20 * Math.log10(v || 1e-9)) / 60)) * 100));

export interface Piece {
  /** 0 or 1: one side alone. `both`: mixed. */
  channel: 0 | 1 | 'both';
  fromMs: number;
  toMs: number;
  gain: number;
  file: string;
}
/** Writes pieces of a recording as 16 kHz mono FLAC. The recording is read once for all of them. */
export async function cutPieces(path: string, pieces: Piece[], silent: Moment[]): Promise<void> {
  const outputs = pieces.flatMap(({ channel, fromMs, toMs, gain, file }) => {
    const filters = [
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      ...silence(silent),
      channel === 'both' ? 'pan=mono|c0=0.5*c0+0.5*c1' : `pan=mono|c0=c${channel}`,
      `atrim=start=${fromMs / 1000}:end=${toMs / 1000}`,
      'asetpts=PTS-STARTPTS',
      `volume=${gain.toFixed(3)}`,
    ];
    return ['-map', '0:a:0', '-af', filters.join(','), '-ar', String(RATE), '-sample_fmt', 's16', file];
  });
  if (outputs.length)
    await run('ffmpeg', ['-y', '-v', 'error', '-i', path, ...outputs], { timeout: 600_000 });
}

/** Writes an MP3 again without some moments. They become silence: the times of the rest do not move. */
export async function silenceMoments(from: string, to: string, moments: Moment[]): Promise<void> {
  const output = ['-af', silence(moments).join(','), '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', to];
  await run('ffmpeg', ['-y', '-v', 'error', '-i', from, ...output], { timeout: 600_000 });
}

/** What the person on the phone heard from `fromMs` to `toMs`: this file in a loop, from its `skipMs`. */
export interface Music {
  /** Without a file, the music of OpenCall. */
  path: string | null;
  fromMs: number;
  toMs: number;
  skipMs: number;
}

/**
 * Makes one MP3 of several, each at its own time, down to `durationMs`. What lies between them is silence, and the
 * music that was played: a time in the file is a time of the call. `fromMs` counts from the beginning of the first one.
 */
export async function joinSounds(
  parts: { path: string; fromMs: number }[],
  durationMs: number,
  music: Music[],
  to: string,
): Promise<void> {
  const format = (layout: string) =>
    `aformat=sample_fmts=fltp:sample_rates=${MUSIC_RATE}:channel_layouts=${layout}`;
  const seconds = (ms: number) => (ms / 1000).toFixed(3);
  const chains = parts.map(({ fromMs }, i) => {
    // Exactly as long as the time until the next one, whatever the length that the file claims.
    const length = seconds((parts[i + 1]?.fromMs ?? durationMs) - fromMs);
    return `[${i}:a:0]${format('stereo')},apad=whole_dur=${length},atrim=end=${length}[p${i}]`;
  });
  const voices = parts.map((_, i) => `[p${i}]`).join('');
  chains.push(`${voices}concat=n=${parts.length}:v=0:a=1[voices]`);
  for (const [i, { fromMs, toMs, skipMs }] of music.entries()) {
    const cut = `atrim=${seconds(skipMs)}:${seconds(skipMs + toMs - fromMs)},asetpts=PTS-STARTPTS`;
    // On our side: the customer hears it.
    const place = `adelay=${Math.round(fromMs)},pan=stereo|c0=0*c0|c1=c0`;
    chains.push(`[${parts.length + i}:a:0]${format('mono')},${cut},${place}[m${i}]`);
  }
  const all = `[voices]${music.map((_, i) => `[m${i}]`).join('')}`;
  chains.push(`${all}amix=inputs=${1 + music.length}:duration=first:normalize=0[whole]`);

  const folder = await mkdtemp(join(tmpdir(), 'opencall-music-'));
  try {
    const ours = join(folder, 'music.pcm');
    if (music.some((m) => !m.path)) await writeFile(ours, Buffer.from(holdMusic().buffer));
    const raw = ['-f', 's16le', '-ar', String(MUSIC_RATE), '-ac', '1'];
    const inputs = [
      ...parts.flatMap(({ path }) => ['-i', path]),
      ...music.flatMap(({ path }) => ['-stream_loop', '-1', ...(path ? ['-i', path] : [...raw, '-i', ours])]),
    ];
    const output = ['-map', '[whole]', '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', to];
    await run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', chains.join(';'), ...output], {
      timeout: 600_000,
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
