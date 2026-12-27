const RATE = 48_000;

/**
 * Default hold music, computed rather than shipped: nothing to license. Slow plucked chords, 19 seconds,
 * loops without a seam. Phone lines cut above 3.4 kHz, so it stays in the middle of the keyboard.
 * 48 kHz, mono. The media worker plays it, and the API puts it in the recording at the same place.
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
