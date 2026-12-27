import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { holdMusic } from '@opencall/contracts/music';
import { describe, expect, it } from 'vitest';
import { beep, RATE, readWav } from './audio.js';

describe('audio', () => {
  it('finds the samples after an extra chunk, as ffmpeg writes them', async () => {
    const chunk = (id: string, body: Buffer) => {
      const head = Buffer.alloc(8);
      head.write(id, 'latin1');
      head.writeUInt32LE(body.length, 4);
      return Buffer.concat([head, body]);
    };
    const pcm = Buffer.from(new Int16Array([1, -2, 300]).buffer);
    const file = join(await mkdtemp(join(tmpdir(), 'oc-')), 'a.wav');
    const chunks = [chunk('fmt ', Buffer.alloc(16)), chunk('LIST', Buffer.alloc(26)), chunk('data', pcm)];
    await writeFile(file, Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE', 'latin1'), ...chunks]));
    expect([...(await readWav(file))]).toEqual([1, -2, 300]);
  });
  it('starts and ends the beep without a click', () => {
    const b = beep();
    expect(Math.abs(b[0]!)).toBeLessThan(10);
    expect(Math.abs(b.at(-1)!)).toBeLessThan(300);
  });
  it('makes music that is audible, not clipped, and loops cleanly', () => {
    const m = holdMusic();
    const peak = m.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    expect(m.length / RATE).toBeCloseTo(19.2);
    expect(peak).toBeGreaterThan(4000);
    expect(peak).toBeLessThan(32000);
    expect(Math.abs(m[0]! - m.at(-1)!)).toBeLessThan(1500);
  });
});
