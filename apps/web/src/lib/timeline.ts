import type {
  Evidence,
  RecordingBreak,
  RecordingView,
  TranscriptSegment,
  TranscriptView,
} from '@opencall/contracts';
import { silences, speech } from '../ui/charts/trace';

/** One recording, placed after the others. There are several only when they could not be joined. */
export interface Part {
  id: string;
  kind: RecordingView['kind'];
  fromMs: number;
  durationMs: number;
  /** When it started, in the time of the call: what the timer showed. */
  callMs: number;
}
/** Everything that can be heard, one recording after the other. Every time on the page counts from its beginning. */
export interface Timeline {
  parts: Part[];
  durationMs: number;
  separated: boolean;
  /** Only the customer: a voicemail. */
  alone: boolean;
  peaks: [number[], number[]] | null;
  /** Long moments without any voice. */
  quiet: [number, number][];
  /** Holds and pauses: what was said is not kept, and the player jumps over them. */
  breaks: RecordingBreak[];
}
const STEP_MS = 250;
/** Shorter silences belong to the conversation. */
const QUIET_MS = 1500;

export function toTimeline(recordings: RecordingView[], answeredAt: string | null): Timeline {
  const parts: Part[] = [];
  let fromMs = 0;
  const ready = recordings.filter((r) => r.status === 'ready' && r.durationMs > 0);
  for (const { id, kind, durationMs, startedAt } of ready) {
    const since =
      kind === 'call' && startedAt && answeredAt ? Date.parse(startedAt) - Date.parse(answeredAt) : null;
    parts.push({ id, kind, fromMs, durationMs, callMs: since === null ? fromMs : Math.max(0, since) });
    fromMs += durationMs;
  }
  const peaks = join(ready, parts, fromMs);
  return {
    parts,
    durationMs: fromMs,
    separated: ready.length > 0 && ready.every((r) => r.separated),
    alone: ready.length > 0 && ready.every((r) => r.kind === 'voicemail'),
    peaks,
    breaks: ready.flatMap((r, i) => {
      const from = parts[i]!.fromMs;
      return r.breaks.map((b) => ({ ...b, fromMs: from + b.fromMs, toMs: from + b.toMs }));
    }),
    quiet: peaks
      ? silences(speech(peaks), QUIET_MS / STEP_MS).map(([a, b]) => [
          a * STEP_MS,
          Math.min(b * STEP_MS, fromMs),
        ])
      : [],
  };
}

function join(ready: RecordingView[], parts: Part[], durationMs: number): Timeline['peaks'] {
  if (!ready.some((r) => r.peaks)) return null;
  const sides: [number[], number[]] = [[], []];
  let i = 0;
  for (let ms = STEP_MS / 2; ms < durationMs; ms += STEP_MS) {
    while (ms >= parts[i]!.fromMs + parts[i]!.durationMs) i++;
    const step = Math.floor((ms - parts[i]!.fromMs) / STEP_MS);
    for (const side of [0, 1] as const) sides[side].push(ready[i]!.peaks?.[side][step] ?? 0);
  }
  return sides;
}

/** Somebody who plays further than this in a hold has chosen to hear its music. */
const ENTRY_MS = 1000;
/** Where to go on when the sound reaches a hold, or a pause. */
export const afterBreak = (breaks: RecordingBreak[], ms: number): number | null =>
  breaks.find(
    (b) => ms >= b.fromMs && ms < (b.why === 'hold' ? Math.min(b.toMs, b.fromMs + ENTRY_MS) : b.toMs),
  )?.toMs ?? null;

/** Position on the page of a moment of one recording. Null: it was deleted. */
export function placeOf({ parts }: Timeline, moment: Pick<Evidence, 'recordingId' | 'atMs'>): number | null {
  const part = parts.find((p) => p.id === moment.recordingId);
  return part ? part.fromMs + Math.min(moment.atMs, part.durationMs) : null;
}
export const partAt = ({ parts }: Pick<Timeline, 'parts'>, ms: number): number =>
  Math.max(
    0,
    parts.findLastIndex((p) => ms >= p.fromMs),
  );
/** Notes keep the time of the call, which also runs while nothing is recorded. */
export function toCallTime(timeline: Timeline, ms: number): number {
  const part = timeline.parts[partAt(timeline, ms)];
  return part ? Math.round(part.callMs + ms - part.fromMs) : Math.round(ms);
}
/** Where a time of the call is heard. During a pause: where the sound comes back. */
export function fromCallTime({ parts, durationMs }: Timeline, callMs: number): number | null {
  if (!parts.length) return null;
  const part = parts.find((p) => callMs < p.callMs + p.durationMs);
  return part ? part.fromMs + Math.max(0, callMs - part.callMs) : durationMs;
}
/** Between two recordings, how long nothing was kept. */
export const cutsOf = ({ parts }: Timeline) =>
  parts.slice(1).map((part, i) => {
    const before = parts[i]!;
    return { atMs: part.fromMs, lengthMs: Math.max(0, part.callMs - before.callMs - before.durationMs) };
  });

/** One sentence of the transcript, placed on the page. */
export interface Sentence extends TranscriptSegment {
  /** Position in the list, from 0. */
  index: number;
}
export function toSentences(timeline: Timeline, transcripts: TranscriptView[]): Sentence[] {
  const all = timeline.parts.flatMap((part) => {
    const found = transcripts.find((t) => t.recordingId === part.id && t.status === 'done');
    return (found?.segments ?? []).map((s) => ({
      ...s,
      startMs: s.startMs + part.fromMs,
      endMs: s.endMs + part.fromMs,
    }));
  });
  return all.map((s, index) => ({ ...s, index }));
}
/** The sentence being said, or the last one said. -1 before the first. */
export function sentenceAt(sentences: Pick<Sentence, 'startMs'>[], ms: number): number {
  let [low, high] = [0, sentences.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sentences[middle]!.startMs <= ms) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** Text cut where the words are unsure, or found by the search. */
export interface Piece {
  text: string;
  unsure: boolean;
  found: boolean;
}
/** Every character gives exactly one, so that positions stay the same. */
const plain = (text: string) =>
  text.replace(/./gsu, (c) => c.toLowerCase().normalize('NFD')[0]!.padEnd(c.length));

/** Spans of the unsure words in the text. The words come in order, but the text may space them otherwise. */
function unsureSpans({ text, words }: Pick<TranscriptSegment, 'text' | 'words'>): [number, number][] {
  const spans: [number, number][] = [];
  let from = 0;
  for (const [, , word, unsure] of words ?? []) {
    const at = text.indexOf(word, from);
    if (at < 0) continue;
    from = at + word.length;
    if (unsure) spans.push([at, from]);
  }
  return spans;
}
export function piecesOf(
  segment: Pick<TranscriptSegment, 'text' | 'words'>,
  found: [number, number][],
): Piece[] {
  const { text } = segment;
  const unsure = unsureSpans(segment);
  const inside = (spans: [number, number][], at: number) => spans.some(([a, b]) => at >= a && at < b);
  const cuts = [...new Set([0, text.length, ...unsure.flat(), ...found.flat()])].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((from, i) => ({
    text: text.slice(from, cuts[i + 1]),
    unsure: inside(unsure, from),
    found: inside(found, from),
  }));
}

export interface Match {
  /** Position of the sentence. */
  index: number;
  span: [number, number];
}
/** Without capitals nor accents, like people type. */
export function searchIn(sentences: Sentence[]) {
  const texts = sentences.map((s) => plain(s.text));
  return (query: string): Match[] => {
    const wanted = plain(query.trim());
    if (wanted.length < 2) return [];
    return texts.flatMap((text, index) => {
      const matches: Match[] = [];
      for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
        matches.push({ index, span: [at, at + wanted.length] });
      }
      return matches;
    });
  };
}
