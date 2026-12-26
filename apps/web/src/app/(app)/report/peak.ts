import type { WeeklyReport } from '@opencall/contracts';

type Grid = WeeklyReport['answered']['grid'];
export interface Peak {
  /** Two hours that follow each other: `from` 12 means 12:00 to 14:00. */
  from: number;
  /** Null: every day of the week. */
  weekday: number | null;
  missed: number;
  /** All the missed calls of the grid. */
  of: number;
}
/** With fewer missed calls, a pattern is luck. */
const ENOUGH = 10;

const windows = (cells: Grid) => {
  const at = new Map<number, number>();
  for (const c of cells)
    for (const from of [c.hour - 1, c.hour])
      if (from >= 0 && from < 23) at.set(from, (at.get(from) ?? 0) + c.missed);
  return at;
};
const highest = (at: Map<number, number>) =>
  [...at].reduce((best, one) => (one[1] > best[1] ? one : best), [0, 0] as [number, number]);

/** The two hours that lose at least four calls out of ten, whatever the day. */
export function peakOf(grid: Grid): Peak | null {
  const of = grid.reduce((n, c) => n + c.missed, 0);
  const [from, missed] = highest(windows(grid));
  return of >= ENOUGH && missed / of >= 0.4 ? { from, weekday: null, missed, of } : null;
}

/** The same two hours on one day only, when that day stands apart from the others. */
export function peakDay(grid: Grid): Peak | null {
  const of = grid.reduce((n, c) => n + c.missed, 0);
  const days = [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
    const at = windows(grid.filter((c) => c.weekday === weekday));
    const [from, missed] = highest(at);
    return { weekday, from, missed, at };
  });
  const best = days.reduce((a, b) => (b.missed > a.missed ? b : a));
  const next = Math.max(...days.filter((d) => d !== best).map((d) => d.at.get(best.from) ?? 0));
  if (of < ENOUGH || best.missed < 5 || best.missed / of < 0.25 || best.missed < next * 1.5) return null;
  return { from: best.from, weekday: best.weekday, missed: best.missed, of };
}
