import type { TranscriptSegment, Voice } from '@opencall/contracts';
import { type Moment, type Side, STEP_MS } from '../../common/sound.js';

type Word = [startMs: number, endMs: number, word: string, unsure: 0 | 1];
/** What the speech service heard in one piece of one channel. */
export interface Heard {
  startMs: number;
  endMs: number;
  text: string;
  words?: Word[];
}
/** The answer of a speech service, in seconds from the start of the piece. OpenAI puts the words next to the segments. */
export interface Answer {
  text?: string;
  language?: string | null;
  segments?: Timed[] | null;
  words?: Timed[] | null;
}
interface Timed {
  start: number;
  end: number;
  text?: string;
  word?: string;
  unsure?: boolean;
  words?: Timed[] | null;
}

// --- Before: cutting and level --------------------------------------------------------------------

/** Pieces stay under the limits of size and time of the services, and one failure costs little. */
const MIN_PIECE_STEPS = (4 * 60_000) / STEP_MS;
const MAX_PIECE_STEPS = (5 * 60_000) / STEP_MS;

/** Cuts where it is the most quiet, so never inside a word. Pieces without any sound are left out. */
export function piecesOf(steps: number[], durationMs: number): Moment[] {
  const pieces: Moment[] = [];
  let from = 0;
  while (from < steps.length) {
    let to = steps.length;
    if (to - from > MAX_PIECE_STEPS) {
      to = from + MIN_PIECE_STEPS;
      for (let i = to; i < from + MAX_PIECE_STEPS; i++) if (steps[i]! < steps[to]!) to = i;
    }
    if (steps.slice(from, to).some((v) => v > 0)) {
      pieces.push([from * STEP_MS, Math.min(to * STEP_MS, durationMs)]);
    }
    from = to;
  }
  return pieces.filter(([a, b]) => b > a);
}

/** Very quiet callers are missed by the detection of voices: their loud parts are brought to half scale. */
export const gainFor = ({ loud }: Side) => (loud > 0 ? Math.min(0.5 / loud, 64) : 1);

// --- After: reading the answers -------------------------------------------------------------------

/** Puts the answer in milliseconds from the start of the recording. */
export function read(answer: Answer, [fromMs, toMs]: Moment): Heard[] {
  const at = (seconds: number) => Math.min(toMs, Math.max(fromMs, fromMs + Math.round(seconds * 1000)));
  const label = (t: Timed) => (t.word ?? t.text ?? '').trim();
  const word = (w: Timed): Word => [at(w.start), at(w.end), label(w), w.unsure ? 1 : 0];
  const loose = (answer.words ?? []).filter(label);
  const segments = (answer.segments ?? []).filter(label);
  if (!segments.length) {
    if (loose.length)
      return loose.map((w) => ({ startMs: at(w.start), endMs: at(w.end), text: label(w), words: [word(w)] }));
    const text = answer.text?.trim();
    return text ? [{ startMs: fromMs, endMs: toMs, text }] : [];
  }
  return segments.map((s, i) => {
    const next = segments[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    const own =
      s.words?.filter(label) ??
      loose.filter((w) => {
        const middle = (w.start + w.end) / 2;
        return (i === 0 || middle >= s.start) && middle < next;
      });
    return {
      startMs: at(s.start),
      endMs: at(s.end),
      text: label(s),
      ...(own.length && { words: own.map(word) }),
    };
  });
}

/** Sentences that Whisper models learnt from subtitles, and write when nobody speaks. */
const SUBTITLES =
  /^\W*(sous-titr|merci d['’]avoir regard|thanks? (you )?for watching|subtitles by|.*amara\.org)/i;

/** False when the service made it up: no letter in it, no sound at that moment, or a known invention. */
export function believable({ text, startMs, endMs }: Heard, side: Side): boolean {
  if (!/[\p{L}\p{N}]/u.test(text) || SUBTITLES.test(text)) return false;
  const steps = side.steps.slice(Math.floor(startMs / STEP_MS), Math.ceil(endMs / STEP_MS) + 1);
  // 46 dB under the loud parts of this voice.
  return steps.some((v) => v > side.loud * 0.005);
}

const JOIN_GAP_MS = 1000;
const JOIN_MAX_MS = 30_000;

/** One conversation from several voices, in the order of speech. Sentences cut by a breath are joined. */
export function merge(voices: { voice: Voice; heard: Heard[] }[]): TranscriptSegment[] {
  const all = voices
    .flatMap(({ voice, heard }) => heard.map((h): TranscriptSegment => ({ voice, ...h })))
    .sort((a, b) => a.startMs - b.startMs);
  const out: TranscriptSegment[] = [];
  for (const s of all) {
    const last = out.at(-1);
    const joins =
      last?.voice === s.voice &&
      s.startMs - last.endMs <= JOIN_GAP_MS &&
      s.endMs - last.startMs <= JOIN_MAX_MS &&
      !last.words === !s.words;
    if (!joins) out.push({ ...s });
    else {
      last.endMs = Math.max(last.endMs, s.endMs);
      last.text += ` ${s.text}`;
      if (s.words) last.words = [...last.words!, ...s.words];
    }
  }
  return out;
}

/** For the search: the words alone. */
export const bodyOf = (segments: TranscriptSegment[]) =>
  segments
    .map((s) => s.text)
    .join('\n')
    .replaceAll('•', '');

/** Services answer `fr`, `fr-FR` or `french`. */
export function languageCode(name: string | null | undefined): string | null {
  const key = name?.trim().toLowerCase() ?? '';
  const names: Record<string, string> = {
    french: 'fr',
    english: 'en',
    spanish: 'es',
    german: 'de',
    italian: 'it',
  };
  return names[key] ?? key.match(/^([a-z]{2})(-|$)/)?.[1] ?? null;
}
