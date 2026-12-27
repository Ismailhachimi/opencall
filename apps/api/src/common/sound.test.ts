import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cutPieces, joinSounds, listen, silenceMoments, toPeaks } from './sound.js';

const folder = mkdtempSync(join(tmpdir(), 'opencall-sound-'));
const at = (name: string) => join(folder, name);
const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args]);
let present = true;
try {
  execFileSync('ffmpeg', ['-version']);
} catch {
  present = false;
}

// ffmpeg is in the image of the API, not on every machine. The end-to-end tests go through the image.
describe.runIf(present)('sound', () => {
  // Left: a quiet voice from 0 to 4 s. Right: a loud one from 4 to 8 s.
  beforeAll(() => {
    const tone = (hz: number, volume: number, from: number, to: number) =>
      `sine=f=${hz}:r=48000:d=8,volume=${volume * 8}:enable='between(t,${from},${to})',volume=0:enable='not(between(t,${from},${to}))'`;
    ffmpeg(
      ...['-f', 'lavfi', '-i', tone(440, 0.01, 0, 4), '-f', 'lavfi', '-i', tone(1000, 0.5, 4, 8)],
      ...['-filter_complex', 'amerge=inputs=2', '-b:a', '128k', at('call.mp3')],
    );
  });
  afterAll(() => rmSync(folder, { recursive: true }));
  const loudest = (steps: number[]) => Math.max(...steps);

  it('makes one sound of several, each at its time', async () => {
    const parts = [0, 10_000].map((fromMs) => ({ path: at('call.mp3'), fromMs }));
    await joinSounds(parts, 18_000, [], at('whole.mp3'));
    const [left, right] = await listen(at('whole.mp3'));
    expect(Math.abs(left.steps.length - 72), '10 s, then 8').toBeLessThanOrEqual(1);
    expect(loudest(right.steps.slice(34, 55)), 'silence between them, and before the voice').toBeLessThan(
      0.001,
    );
    expect(loudest(left.steps.slice(41, 55))).toBeGreaterThan(0.005);
    expect(loudest(right.steps.slice(58, 70))).toBeGreaterThan(0.3);
  });
  it('plays the music on our side, in a loop, and only while they wait', async () => {
    const own = at('own.wav');
    // One second: loud, then quiet.
    ffmpeg('-f', 'lavfi', '-i', "sine=f=600:r=48000:d=1,volume=4:enable='lt(t,0.5)'", own);
    const parts = [{ path: at('call.mp3'), fromMs: 0 }];
    for (const path of [own, null]) {
      await joinSounds(parts, 20_000, [{ path, fromMs: 10_000, toMs: 18_000, skipMs: 500 }], at('m.mp3'));
      const [left, right] = await listen(at('m.mp3'));
      expect(Math.abs(right.steps.length - 80), 'as long as asked').toBeLessThanOrEqual(1);
      expect(loudest(left.steps.slice(34)), 'they do not play it').toBeLessThan(0.001);
      expect(loudest(right.steps.slice(34, 39))).toBeLessThan(0.001);
      expect(Math.min(...right.steps.slice(42, 71))).toBeGreaterThan(0.005);
      expect(loudest(right.steps.slice(74))).toBeLessThan(0.001);
      if (path) expect(right.steps[42]! / right.steps[40]!, 'begins half a second later').toBeGreaterThan(2);
    }
  });
  it('measures both sides apart', async () => {
    const [left, right] = await listen(at('call.mp3'));
    expect(left.loud).toBeCloseTo(0.01, 2);
    expect(right.loud).toBeCloseTo(0.5, 1);
    expect(left.steps.length).toBeGreaterThanOrEqual(32);
    expect(loudest(left.steps.slice(18, 31))).toBeLessThan(0.001);
    expect(loudest(right.steps.slice(0, 14))).toBeLessThan(0.001);
    const peaks = toPeaks(right);
    expect(peaks[4]).toBe(0);
    expect(peaks[24]).toBeGreaterThan(80);
  });

  it('cuts one side at the right level, without the moments on hold', async () => {
    const piece = { channel: 0 as const, fromMs: 1000, toMs: 5000, gain: 40, file: at('piece.flac') };
    await cutPieces(at('call.mp3'), [piece], [[1000, 2000]]);
    const [side] = await listen(piece.file);
    expect(side.steps).toHaveLength(16);
    expect(loudest(side.steps.slice(0, 3))).toBeLessThan(0.001);
    // 0.01 x 40, as a mean, minus the 3 dB that ffmpeg takes when it doubles a mono file.
    expect(side.steps[6]).toBeCloseTo((0.4 / Math.SQRT2) * Math.SQRT1_2, 1);
    expect(loudest(side.steps.slice(13))).toBeLessThan(0.05);
  });

  it('silences a moment on both sides and moves nothing else', async () => {
    await silenceMoments(at('call.mp3'), at('silenced.mp3'), [[1000, 2000]]);
    const [left, right] = await listen(at('silenced.mp3'));
    expect(loudest(left.steps.slice(5, 7))).toBeLessThan(0.0005);
    expect(left.steps[2]).toBeGreaterThan(0.004);
    expect(left.steps[10]).toBeGreaterThan(0.004);
    expect(right.steps[24]).toBeGreaterThan(0.3);
    expect(right.steps[14]).toBeLessThan(0.05);
  });

  it('says that a file is not sound', async () => {
    await expect(listen(at('nothing.mp3'))).rejects.toThrow('ffmpeg could not read');
  });
});
