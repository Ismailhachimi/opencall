import type { TranscriptSegment } from '@opencall/contracts';
import type { Moment } from '../../common/sound.js';

/** Sensible choices, not a standard. */
const BREATH_MS = 300;
const TURN_GAP_MS = 2000;
/** Shorter than this, "yes, all right" takes nobody's turn. */
const REPLY_MS = 1000;
const SILENCE_MS = 3000;
const OVERLAP_MS = 300;
const ESTABLISHED_MS = 1000;
const MIN_SPEECH_MS = 20_000;

export interface Part {
  /** Start of the recording, counted from the start of the first one. */
  offsetMs: number;
  durationMs: number;
  segments: TranscriptSegment[];
  asides: Moment[];
}

const length = (moments: Moment[]) => moments.reduce((sum, [a, b]) => sum + b - a, 0);
const lasts = ([a, b]: Moment) => b - a;

/** Joins moments separated by `gap` or less. */
export function join(moments: Moment[], gap = 0): Moment[] {
  const out: Moment[] = [];
  for (const [a, b] of moments.filter((m) => lasts(m) > 0).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a - last[1] <= gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** What is left once `holes` are taken out. */
export function subtract(moments: Moment[], holes: Moment[]): Moment[] {
  let left = join(moments);
  for (const [from, to] of holes) {
    left = left.flatMap(([a, b]): Moment[] =>
      to <= a || from >= b
        ? [[a, b]]
        : (
            [
              [a, from],
              [to, b],
            ] as Moment[]
          ).filter((m) => lasts(m) > 0),
    );
  }
  return left;
}

/** The longest run of one person. A pause of two seconds does not end it, nor a short reply of the other. */
function longest(own: Moment[], other: Moment[]): number {
  const replies = other.filter((m) => lasts(m) >= REPLY_MS);
  let best = 0;
  let turn: Moment | null = null;
  for (const [a, b] of own) {
    const [start, end]: Moment = turn ?? [0, 0];
    const cut = replies.some(([from, to]) => from >= start && from < a && to >= end);
    if (turn && !cut && a - end <= TURN_GAP_MS) turn[1] = b;
    else turn = [a, b];
    best = Math.max(best, lasts(turn));
  }
  return best;
}

/** `by` starts while `on` has the floor, `on` gives up, `by` goes on. */
const interruptions = (by: Moment[], on: Moment[]) =>
  by.filter(
    (m) =>
      lasts(m) >= REPLY_MS &&
      on.some(([a, b]) => m[0] - a >= ESTABLISHED_MS && b - m[0] >= OVERLAP_MS && m[1] > b),
  ).length;

/** How long we leave the other person before we speak: the middle value. */
function answerDelay(us: Moment[], them: Moment[]): number | null {
  const delays = us.flatMap(([start], i) => {
    const before = them.filter((m) => lasts(m) >= REPLY_MS && m[1] <= start).at(-1);
    const ours = us[i - 1];
    if (!before || (ours && ours[1] > before[1])) return [];
    const delay = start - before[1];
    return delay < SILENCE_MS * 2 ? [delay] : [];
  });
  return delays.sort((a, b) => a - b)[Math.floor(delays.length / 2)] ?? null;
}

/** Figures computed from who speaks when. No model. Null when the two voices are not apart. */
export function measure(parts: Part[]) {
  const segments = parts.flatMap(({ offsetMs, segments }) => segments.map((s) => ({ s, offsetMs })));
  if (!segments.length || segments.some(({ s }) => s.voice === 'unknown')) return null;

  const endMs = Math.max(...parts.map((p) => p.offsetMs + p.durationMs));
  const recorded = parts.map((p): Moment => [p.offsetMs, p.offsetMs + p.durationMs]);
  // On hold, or not recorded: nobody can say what happened.
  const holes = [
    ...subtract([[0, endMs]], recorded),
    ...parts.flatMap((p) => p.asides.map(([a, b]): Moment => [a + p.offsetMs, b + p.offsetMs])),
  ];
  const speech = (voice: 'us' | 'them') => {
    const spoken = segments
      .filter(({ s }) => s.voice === voice)
      .flatMap(({ s, offsetMs }) =>
        (s.words ?? [[s.startMs, s.endMs]]).map(([a, b]): Moment => [a + offsetMs, b + offsetMs]),
      );
    return join(subtract(spoken, holes), BREATH_MS);
  };
  const [us, them] = [speech('us'), speech('them')];
  const [usMs, themMs] = [length(us), length(them)];
  const usWords = segments
    .filter(({ s }) => s.voice === 'us')
    .reduce((n, { s }) => n + (s.words?.length ?? s.text.split(/\s+/).length), 0);
  const silences = subtract([[0, endMs]], [...us, ...them, ...holes]).filter((m) => lasts(m) >= SILENCE_MS);
  return {
    usMs,
    themMs,
    usLongestMs: longest(us, them),
    themLongestMs: longest(them, us),
    usWordsPerMin: usMs >= MIN_SPEECH_MS ? Math.round(usWords / (usMs / 60_000)) : null,
    usInterrupts: interruptions(us, them),
    silenceMs: length(silences),
    answerDelayMs: answerDelay(us, them),
  };
}
