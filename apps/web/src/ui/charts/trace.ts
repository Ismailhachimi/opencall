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

/** The same, for a drawing: as high as somebody spoke loud and long, and still visible after a single short word. */
export function heights(levels: readonly number[], count: number): number[] {
  return slices(levels, count).map((loudest, i) => {
    const from = Math.floor((i * levels.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / count));
    let sum = 0;
    for (let j = from; j < to; j++) sum += levels[j]!;
    const level = loudest * 0.4 + (sum / (to - from)) * 0.6;
    // Without this, loud and quiet words look alike: a voice stays within a few decibels.
    return level < SILENCE ? level : Math.max(SILENCE, 100 * (level / 100) ** 1.6);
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

/** Between the loudest voice and the quietest words, in the decibels of a recording (60 make 100). */
const RANGE = 50;
const at = (sorted: number[], share: number) => sorted[Math.floor(share * (sorted.length - 1))] ?? 0;

/**
 * What each side says in a recording, without the noise around it: 0 is nobody, 100 is loud for this person.
 * The API measures in decibels. There, the noise of a phone line is a third as high as a voice.
 */
export function speech(peaks: readonly [readonly number[], readonly number[]]): [number[], number[]] {
  const sides = peaks.map((side) => {
    const sorted = [...side].sort((a, b) => a - b);
    const heard = sorted.filter((v) => v >= SILENCE);
    return { side, noise: at(sorted, 0.2), loud: at(heard, 0.95) };
  });
  // The echo of the other person is far under both voices. It must not fill the side of somebody who says nothing.
  const loudest = Math.max(...sides.map((s) => s.loud));
  return sides.map(({ side, noise, loud }) => {
    const top = Math.max(loud, loudest - RANGE / 2, SILENCE + 1);
    const floor = Math.max(SILENCE, loudest - RANGE, Math.min(noise + 8, top - 20));
    // tracePath takes the root of what it gets, to show the quiet part of a linear measure.
    return side.map((v) => (v <= floor ? 0 : 100 * Math.min(1, (v - floor) / (top - floor)) ** 2));
  }) as [number[], number[]];
}

/** Where nobody speaks for a while, in steps: the bare parts of the line. */
export function silences(sides: readonly (readonly number[])[], least: number): [number, number][] {
  const found: [number, number][] = [];
  const length = Math.max(0, ...sides.map((s) => s.length));
  let from = 0;
  for (let i = 0; i <= length; i++) {
    if (i < length && sides.every((s) => (s[i] ?? 0) < SILENCE)) continue;
    if (i - from >= least) found.push([from, i]);
    from = i + 1;
  }
  return found;
}
