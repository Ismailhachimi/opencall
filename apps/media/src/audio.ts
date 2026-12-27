import { open } from 'node:fs/promises';

export const RATE = 48_000;
/**
 * 100 ms handed over at a time. Each hand-over crosses from Node to the Rust SDK, which costs far more than the
 * audio itself: with 10 ms, 50 simultaneous calls had audible holes.
 */
export const FRAME = RATE / 10;
/** Audio kept ahead in the SDK, in ms: covers a pause of Node. Emptied at once when the script changes. */
export const AHEAD_MS = 500;

/** Reads the PCM of a 48 kHz mono 16-bit WAV: the only format the API writes. */
export async function readWav(path: string): Promise<Int16Array> {
  const handle = await open(path);
  try {
    const file = await handle.readFile();
    if (file.toString('latin1', 0, 4) !== 'RIFF') throw new Error(`${path} is not a WAV file`);
    for (let at = 12; at + 8 <= file.length; ) {
      const size = file.readUInt32LE(at + 4);
      if (file.toString('latin1', at, at + 4) === 'data') {
        const data = file.subarray(at + 8, Math.min(at + 8 + size, file.length));
        // WAV and every processor we run on are little-endian: copy as is.
        const samples = new Int16Array(data.length >> 1);
        Buffer.from(samples.buffer).set(data.subarray(0, samples.byteLength));
        return samples;
      }
      at += 8 + size + (size % 2);
    }
    throw new Error(`${path} has no audio`);
  } finally {
    await handle.close();
  }
}

export function beep(): Int16Array {
  const length = RATE * 0.4;
  const fade = RATE * 0.01;
  return Int16Array.from({ length }, (_, i) => {
    const envelope = Math.min(1, i / fade, (length - i) / fade);
    return Math.sin((2 * Math.PI * 1000 * i) / RATE) * envelope * 9000;
  });
}
