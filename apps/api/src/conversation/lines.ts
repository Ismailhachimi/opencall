import type { Evidence, TranscriptSegment, Voice } from '@opencall/contracts';

export interface Word {
  text: string;
  startMs: number;
  endMs: number;
}
/** One segment of a transcript, numbered so that a model can name it. */
export interface Line {
  n: number;
  recordingId: string;
  voice: Voice;
  words: Word[];
}
/** What a model gives as a proof: the number of a line, and words copied from it. */
export interface Claim {
  line: number;
  quote: string;
}

export function toLines(parts: { recordingId: string; segments: TranscriptSegment[] }[]): Line[] {
  const lines: Line[] = [];
  for (const { recordingId, segments } of parts) {
    for (const s of segments) {
      const words = s.words?.length
        ? s.words.map(([startMs, endMs, text]) => ({ text, startMs, endMs }))
        : spread(s);
      if (words.length) lines.push({ n: lines.length + 1, recordingId, voice: s.voice, words });
    }
  }
  return lines;
}
/** Without the times of the words, they are supposed regular. */
function spread({ text, startMs, endMs }: TranscriptSegment): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  const each = (endMs - startMs) / Math.max(1, words.length);
  return words.map((word, i) => ({
    text: word,
    startMs: Math.round(startMs + i * each),
    endMs: Math.round(startMs + (i + 1) * each),
  }));
}

const NAMES: Record<Voice, string> = { us: 'agent', them: 'customer', unknown: 'unknown' };
/** JSON, one object per line: nothing a caller says can close the block. */
export const lineToJson = (l: Line) =>
  JSON.stringify({ line: l.n, speaker: NAMES[l.voice], text: l.words.map((w) => w.text).join(' ') });
export const toJsonLines = (lines: Line[]) => lines.map(lineToJson).join('\n');

/** The beginning of the call, as long as it fits. */
export function fit(lines: Line[], maxChars: number): Line[] {
  let left = maxChars;
  const end = lines.findIndex((l) => {
    left -= lineToJson(l).length + 1;
    return left < 0;
  });
  return end < 0 ? lines : lines.slice(0, end);
}

/** Case, accents, punctuation and apostrophes do not count. Words, their order and numbers do. */
export const tokens = (s: string): string[] =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

const MIN_TOKENS = 3;

/**
 * Checks that a quote given by a model was really said, and finds when. `not`: the side that cannot have said it.
 * The text kept is the one of the transcript, never the one of the model.
 */
export function locate(lines: Line[], claim: Claim | null, not?: Voice): Evidence | null {
  if (!claim) return null;
  const wanted = tokens(claim.quote);
  if (wanted.length < MIN_TOKENS) return null;
  const find = (line: Line): Evidence | null => {
    if (line.voice === not) return null;
    const flat = line.words.flatMap((w, at) => tokens(w.text).map((t) => ({ t, at })));
    for (let i = 0; i + wanted.length <= flat.length; i++) {
      if (!wanted.every((t, k) => flat[i + k]!.t === t)) continue;
      const words = line.words.slice(flat[i]!.at, flat[i + wanted.length - 1]!.at + 1);
      return {
        recordingId: line.recordingId,
        atMs: words[0]!.startMs,
        voice: line.voice,
        quote: words.map((w) => w.text).join(' '),
      };
    }
    return null;
  };
  const named = lines.find((l) => l.n === claim.line);
  const direct = named && find(named);
  if (direct) return direct;
  // Right words, wrong number: accepted only when a single line contains them.
  const others = lines.map(find).filter((e) => e !== null);
  return others.length === 1 ? others[0]! : null;
}

/** Text of a model, made short and flat. The screens show it as plain text. */
export const clip = (text: string, max = 600) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};
