import type { Line } from './lines.js';

/** Figures computed from who speaks when. No model involved. Times in ms. */
export interface Span {
  startMs: number;
  endMs: number;
}
export interface Speech {
  us: Span[];
  them: Span[];
  usWords: number;
  holds: Span[];
  durationMs: number;
}
export interface Metrics {
  usMs: number;
  themMs: number;
  usLongestMs: number;
  themLongestMs: number;
  usWordsPerMin: number | null;
  usInterrupts: number;
  silenceMs: number;
  answerDelayMs: number | null;
}

/** Sensible choices of ours, not a standard. */
export const RULES = {
  /** Between two words of the same breath. */
  breathMs: 300,
  /** The same person is still speaking after a pause this long. */
  turnGapMs: 2000,
  /** A shorter "oui, d'accord" does not take the turn. */
  backchannelMs: 1000,
  silenceMs: 3000,
  minOverlapMs: 300,
  /** Somebody can only be interrupted after speaking this long. */
  establishedMs: 1000,
  /** Speed means nothing on less speech. */
  minSpeechMs: 20_000,
};

const length = (spans: Span[]) => spans.reduce((t, s) => t + s.endMs - s.startMs, 0);

/** Joins spans separated by less than `gap`. */
export function merge(spans: Span[], gap = 0): Span[] {
  const out: Span[] = [];
  for (const s of spans.filter((x) => x.endMs > x.startMs).sort((a, b) => a.startMs - b.startMs)) {
    const last = out.at(-1);
    if (last && s.startMs - last.endMs <= gap) last.endMs = Math.max(last.endMs, s.endMs);
    else out.push({ ...s });
  }
  return out;
}
/** What is left of `spans` once `holes` are taken out. */
export function subtract(spans: Span[], holes: Span[]): Span[] {
  let left = merge(spans);
  for (const h of holes) {
    left = left.flatMap((s) =>
      h.endMs <= s.startMs || h.startMs >= s.endMs
        ? [s]
        : [
            { startMs: s.startMs, endMs: h.startMs },
            { startMs: h.endMs, endMs: s.endMs },
          ].filter((x) => x.endMs > x.startMs),
    );
  }
  return left;
}
const real = (s: Span) => s.endMs - s.startMs >= RULES.backchannelMs;

function longestTurn(own: Span[], other: Span[]): number {
  const cuts = other.filter(real);
  let [best, turn] = [0, null as Span | null];
  for (const s of own) {
    const { startMs = 0, endMs = 0 } = turn ?? {};
    const cut = cuts.some((c) => c.startMs < s.startMs && c.endMs >= endMs && c.startMs >= startMs);
    turn = turn && !cut && s.startMs - endMs <= RULES.turnGapMs ? { startMs, endMs: s.endMs } : { ...s };
    best = Math.max(best, turn.endMs - turn.startMs);
  }
  return best;
}
/** `by` starts while `on` has been speaking for a second, `on` gives up, `by` keeps the floor. */
const interruptions = (by: Span[], on: Span[]) =>
  by.filter(
    (b) =>
      real(b) &&
      on.some(
        (o) =>
          b.startMs - o.startMs >= RULES.establishedMs &&
          o.endMs - b.startMs >= RULES.minOverlapMs &&
          b.endMs > o.endMs,
      ),
  ).length;

export function measure(speech: Speech): Metrics {
  const us = merge(subtract(speech.us, speech.holds), RULES.breathMs);
  const them = merge(subtract(speech.them, speech.holds), RULES.breathMs);
  const usMs = length(us);
  const nobody = subtract([{ startMs: 0, endMs: speech.durationMs }], [...us, ...them, ...speech.holds]);
  // How long the customer waits for our words once they have finished.
  const delays = us
    .flatMap((a, i) => {
      const before = them.filter((c) => real(c) && c.endMs <= a.startMs).at(-1);
      if (!before || (i > 0 && us[i - 1]!.endMs > before.endMs)) return [];
      const delay = a.startMs - before.endMs;
      return delay < RULES.silenceMs * 2 ? [delay] : [];
    })
    .sort((x, y) => x - y);
  return {
    usMs,
    themMs: length(them),
    usLongestMs: longestTurn(us, them),
    themLongestMs: longestTurn(them, us),
    usWordsPerMin: usMs >= RULES.minSpeechMs ? Math.round(speech.usWords / (usMs / 60_000)) : null,
    usInterrupts: interruptions(us, them),
    silenceMs: length(nobody.filter((s) => s.endMs - s.startMs >= RULES.silenceMs)),
    answerDelayMs: delays[Math.floor(delays.length / 2)] ?? null,
  };
}

/** Puts the parts of a paused recording one after the other, with a pause between them that counts for nothing. */
export function speechOf(
  lines: Line[],
  parts: { recordingId: string; startedAt: Date | null; durationMs: number }[],
  holds: { from: Date; to: Date }[],
): Speech {
  const out: Speech = { us: [], them: [], usWords: 0, holds: [], durationMs: 0 };
  for (const part of parts) {
    const at = out.durationMs;
    for (const line of lines.filter((l) => l.recordingId === part.recordingId)) {
      const spans = line.words.map((w) => ({ startMs: at + w.startMs, endMs: at + w.endMs }));
      if (line.voice === 'us') {
        out.us.push(...spans);
        out.usWords += line.words.length;
      } else if (line.voice === 'them') out.them.push(...spans);
    }
    const start = part.startedAt?.getTime();
    if (start) {
      for (const h of holds) {
        const [from, to] = [h.from, h.to].map((d) =>
          Math.min(part.durationMs, Math.max(0, d.getTime() - start)),
        );
        if (to! > from!) out.holds.push({ startMs: at + from!, endMs: at + to! });
      }
    }
    const end = at + part.durationMs;
    out.durationMs = end + 10_000;
    out.holds.push({ startMs: end, endMs: out.durationMs });
  }
  return out;
}
