/** Bars are 2 px wide, every 3 px. */
export const PITCH = 3;

/** The loudest moment of each of the `count` slices. A mean would hide short words. */
export function slices(samples: readonly number[], count: number): number[] {
  if (count <= 0 || !samples.length) return [];
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * samples.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * samples.length) / count));
    let loudest = 0;
    for (let j = from; j < to; j++) loudest = Math.max(loudest, samples[j]!);
    return loudest;
  });
}

/** Room noise is not speech: under this level, out of 100, the line stays bare. */
export const SILENCE = 4;

/** One SVG path for a whole voice. `side`: above the line, below it, or centred when voices are not separated. */
export function tracePath(
  levels: readonly number[],
  middle: number,
  half: number,
  side: 'up' | 'down' | 'both',
) {
  let d = '';
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i]!;
    if (level < SILENCE) continue;
    // Speech is mostly quiet with a few peaks: the root keeps the quiet part visible.
    const size = Math.max(2, Math.round(Math.sqrt(Math.min(100, level) / 100) * half));
    const x = i * PITCH + 1;
    if (side === 'up') d += `M${x} ${middle - 1}v${-size}`;
    else if (side === 'down') d += `M${x} ${middle + 1}v${size}`;
    else d += `M${x} ${middle - size}v${2 * size}`;
  }
  return d;
}
