import type { TranscriptSegment, Voice } from '@opencall/contracts';
import type { Answer, Timed } from '../../ai/speech-services.js';
import { type Moment, type Side, STEP_MS } from '../../common/sound.js';

type Word = [startMs: number, endMs: number, word: string, unsure: 0 | 1];
/** What the speech service heard in one piece of one channel. */
export interface Heard {
  startMs: number;
  endMs: number;
  text: string;
  words?: Word[];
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

/** Short enough to know when each thing was said, long enough to be understood. */
const MAX_SENTENCE_STEPS = 20_000 / STEP_MS;
/** A breath. Shorter silences are inside words. */
const BREATH_STEPS = 750 / STEP_MS;
/** What is not cut starts and ends with this much silence, so that no first letter is lost. */
const EDGE_STEPS = 1;

/**
 * For a service that gives no times: each run of voice between two breaths, cut again where it is the most quiet when
 * it lasts. Nothing silent is sent, so nothing silent is paid.
 */
export function sentencesOf({ steps, loud }: Side, durationMs: number): Moment[] {
  // 30 dB under the loud parts of this voice.
  const voiced = (i: number) => steps[i]! > loud * 0.03;
  const runs: [number, number][] = [];
  for (let i = 0; i < steps.length; i++) {
    if (!voiced(i)) continue;
    const last = runs.at(-1);
    if (last && i - last[1] < BREATH_STEPS) last[1] = i + 1;
    else runs.push([i, i + 1]);
  }
  return runs
    .flatMap(([from, to]) => {
      const parts: [number, number][] = [];
      let start = from;
      while (to - start > MAX_SENTENCE_STEPS) {
        // In the second half, so that no part is tiny.
        let cut = start + MAX_SENTENCE_STEPS / 2;
        for (let i = cut; i < start + MAX_SENTENCE_STEPS; i++) if (steps[i]! < steps[cut]!) cut = i;
        parts.push([start, cut]);
        start = cut;
      }
      parts.push([start, to]);
      return parts.map(([a, b]): Moment => [a === from ? a - EDGE_STEPS : a, b === to ? b + EDGE_STEPS : b]);
    })
    .map(([a, b]): Moment => [Math.max(0, a * STEP_MS), Math.min(durationMs, b * STEP_MS)])
    .filter(([a, b]) => b > a);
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
  return segments.flatMap((s, i) => {
    const next = segments[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    const own =
      s.words?.filter(label) ??
      loose.filter((w) => {
        const middle = (w.start + w.end) / 2;
        return (i === 0 || middle >= s.start) && middle < next;
      });
    const heard = { startMs: at(s.start), endMs: at(s.end), text: label(s) };
    return own.length ? atPauses({ ...heard, words: own.map(word) }) : heard;
  });
}

const PAUSE_MS = 2000;

/** Some services write one sentence over a long pause, during which the other person spoke. */
function atPauses(heard: Heard & { words: Word[] }): Heard[] {
  const { words } = heard;
  const texts = heard.text.split(/\s+/);
  // Without one word of text per timed word, nothing says where to cut the text.
  if (texts.length !== words.length) return [heard];
  const starts = words.flatMap((w, i) => (i && w[0] - words[i - 1]![1] > PAUSE_MS ? i : []));
  if (!starts.length) return [heard];
  return [0, ...starts].map((from, i) => {
    const part = words.slice(from, starts[i]);
    const text = texts.slice(from, starts[i]).join(' ');
    return { startMs: part[0]![0], endMs: part.at(-1)![1], text, words: part };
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

/** Services answer `fr`, `fr-FR`, `fra` or `french`. */
export function languageCode(name: string | null | undefined): string | null {
  const key = name?.trim().toLowerCase() ?? '';
  const names: Record<string, string> = {
    french: 'fr',
    english: 'en',
    spanish: 'es',
    german: 'de',
    italian: 'it',
  };
  if (names[key]) return names[key];
  if (!/^[a-z]{2,3}(-|$)/.test(key)) return null;
  // Three letters become two when the language has both.
  const { language } = new Intl.Locale(key.split('-')[0]!);
  return language.length === 2 ? language : null;
}
