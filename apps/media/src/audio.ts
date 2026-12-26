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

/**
 * Default hold music, computed rather than shipped: nothing to license. Slow plucked chords, 19 seconds,
 * loops without a seam. Phone lines cut above 3.4 kHz, so it stays in the middle of the keyboard.
 */
export function holdMusic(): Int16Array {
  const chords = [
    [57, 64, 69, 72, 76],
    [53, 60, 65, 69, 72],
    [48, 60, 64, 67, 72],
    [55, 62, 67, 71, 74],
  ];
  const beat = 0.6;
  const beats = 32;
  const mix = new Float32Array(Math.round(RATE * beat * beats));
  for (let step = 0; step < beats * 2; step++) {
    const chord = chords[Math.floor(step / 16) % chords.length]!;
    const note = chord[[0, 2, 3, 4, 3, 2, 1, 2][step % 8]!]!;
    const frequency = 440 * 2 ** ((note - 69) / 12);
    const start = Math.round(step * 0.5 * beat * RATE);
    const length = Math.round(1.8 * RATE);
    for (let i = 0; i < length; i++) {
      const t = i / RATE;
      const envelope =
        Math.min(1, t / 0.008) * Math.exp(-2.6 * t) * Math.min(1, (length - i) / (0.05 * RATE));
      const phase = 2 * Math.PI * frequency * t;
      const at = (start + i) % mix.length; // Wraps, so that the loop has no gap.
      mix[at] = mix[at]! + envelope * (Math.sin(phase) + 0.25 * Math.sin(2 * phase) * Math.exp(-4 * t));
    }
  }
  return Int16Array.from(mix, (v) => Math.max(-1, Math.min(1, v * 0.16)) * 32767);
}
