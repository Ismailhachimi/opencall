/** What we listen to. Both the detector of speech and every speech service want this rate. */
export const EAR_RATE = 16_000;
/** 32 ms: the only length that the detector takes. */
export const EAR_FRAME = 512;
export const EAR_FRAME_MS = 32;
export const MOUTH_RATE = 48_000;

export interface Sound {
  rate: number;
  samples: Int16Array;
}

export function toWav({ rate, samples }: Sound): Buffer<ArrayBuffer> {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]);
}

/** Mono, 16 bits. */
export function fromWav(file: Buffer): Sound {
  if (file.toString('latin1', 0, 4) !== 'RIFF') throw new Error('This is not a WAV file');
  let rate = 0;
  for (let at = 12; at + 8 <= file.length; ) {
    const [name, size] = [file.toString('latin1', at, at + 4), file.readUInt32LE(at + 4)];
    if (name === 'fmt ') rate = file.readUInt32LE(at + 12);
    // A length of 0 or 4 GB: written by somebody who did not know it yet.
    if (name === 'data')
      return { rate, samples: toSamples(file.subarray(at + 8, at + 8 + (size || file.length))) };
    at += 8 + size + (size % 2);
  }
  throw new Error('This WAV file has no audio');
}

export function toSamples(bytes: Uint8Array): Int16Array {
  const samples = new Int16Array(bytes.length >> 1);
  Buffer.from(samples.buffer).set(bytes.subarray(0, samples.byteLength));
  return samples;
}

export function joined(parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Straight lines between samples: enough for a phone, which cuts everything above 3.4 kHz. */
export function resample({ rate, samples }: Sound, to: number): Int16Array {
  if (rate === to) return samples;
  const step = rate / to;
  return Int16Array.from({ length: Math.floor(samples.length / step) }, (_, i) => {
    const at = Math.floor(i * step);
    const between = i * step - at;
    return samples[at]! * (1 - between) + (samples[at + 1] ?? samples[at]!) * between;
  });
}

const QUIET = 250;
/** A voice often starts with a tenth of a second of nothing, and the caller is waiting. */
export function withoutSilence({ rate, samples }: Sound): Sound {
  const first = samples.findIndex((s) => Math.abs(s) >= QUIET);
  return {
    rate,
    samples: first < 0 ? samples : samples.subarray(Math.max(0, first - Math.round(rate / 50))),
  };
}
