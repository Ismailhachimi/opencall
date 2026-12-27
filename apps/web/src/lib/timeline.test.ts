import type { RecordingView, TranscriptView } from '@opencall/contracts';
import { expect, it } from 'vitest';
import {
  afterBreak,
  cutsOf,
  fromCallTime,
  partAt,
  piecesOf,
  placeOf,
  searchIn,
  sentenceAt,
  toCallTime,
  toSentences,
  toTimeline,
} from './timeline';

const answeredAt = '2026-01-05T10:00:00.000Z';
const recording = (id: string, startedAt: string, durationMs: number, loud: number[]): RecordingView => ({
  id,
  kind: 'call',
  status: 'ready',
  durationMs,
  startedAt,
  breaks: [],
  separated: true,
  peaks: [loud, loud.map(() => 0)],
  expiresAt: null,
});
/** Answered, recorded from 0:01 to 0:03, paused, recorded again from 0:10 to 0:12. */
const paused = toTimeline(
  [
    recording('a', '2026-01-05T10:00:01.000Z', 2000, [80, 80, 80, 80, 80, 80, 80, 80]),
    { ...recording('lost', '2026-01-05T10:00:05.000Z', 0, []), status: 'failed', peaks: null },
    recording('b', '2026-01-05T10:00:10.000Z', 2100, [0, 0, 0, 0, 0, 0, 0, 80]),
  ],
  answeredAt,
);

it('puts the recordings of a call one after the other', () => {
  expect(paused.parts.map((p) => [p.id, p.fromMs, p.callMs])).toEqual([
    ['a', 0, 1000],
    ['b', 2000, 10_000],
  ]);
  expect(paused.durationMs).toBe(4100);
  expect(paused.peaks![0]).toHaveLength(16);
  expect(cutsOf(paused)).toEqual([{ atMs: 2000, lengthMs: 7000 }]);
  expect([0, 1999, 2000, 4100].map((ms) => partAt(paused, ms))).toEqual([0, 0, 1, 1]);
});

it('places a hold, and where the sound comes back', () => {
  const hold = { why: 'hold' as const, fromMs: 500, toMs: 1500, lengthMs: 900 };
  const { breaks } = toTimeline(
    [
      recording('a', '2026-01-05T10:00:01.000Z', 2000, []),
      { ...recording('b', '2026-01-05T10:00:10.000Z', 2100, []), breaks: [hold] },
    ],
    answeredAt,
  );
  expect(breaks).toEqual([{ ...hold, fromMs: 2500, toMs: 3500 }]);
  expect([2499, 2500, 3499, 3500].map((ms) => afterBreak(breaks, ms))).toEqual([null, 3500, 3500, null]);
  // Somebody clicked in the middle of a long one: they hear the music. A pause has none.
  const long = { ...hold, fromMs: 0, toMs: 9000 };
  expect(afterBreak([long], 4000)).toBeNull();
  expect(afterBreak([{ ...long, why: 'pause' }], 4000)).toBe(9000);
});

it('finds a moment of one recording, and nothing for a deleted one', () => {
  expect(placeOf(paused, { recordingId: 'b', atMs: 500 })).toBe(2500);
  expect(placeOf(paused, { recordingId: 'gone', atMs: 500 })).toBeNull();
});

it('goes from the time of the call to the sound and back', () => {
  expect(toCallTime(paused, 2500)).toBe(10_500);
  expect(fromCallTime(paused, 10_500)).toBe(2500);
  // Said during the pause: where the sound comes back.
  expect(fromCallTime(paused, 6000)).toBe(2000);
  expect(fromCallTime(paused, 99_000)).toBe(4100);
  expect(fromCallTime(toTimeline([], answeredAt), 5)).toBeNull();
});

it('knows where nobody speaks', () => expect(paused.quiet).toEqual([[2000, 3750]]));

const said = (recordingId: string, ...texts: string[]): TranscriptView => ({
  recordingId,
  status: 'done',
  reason: null,
  language: 'fr',
  segments: texts.map((text, i) => ({ voice: 'them', startMs: i * 600, endMs: i * 600 + 500, text })),
});

it('numbers the sentences over all the recordings', () => {
  const sentences = toSentences(paused, [said('b', 'Trois'), said('a', 'Un', 'Deux')]);
  expect(sentences.map((s) => [s.index, s.startMs, s.text])).toEqual([
    [0, 0, 'Un'],
    [1, 600, 'Deux'],
    [2, 2000, 'Trois'],
  ]);
  expect([-1, 0, 599, 600, 5000].map((ms) => sentenceAt(sentences, ms))).toEqual([-1, 0, 0, 1, 2]);
});

it('searches without accents nor capitals', () => {
  const find = searchIn(toSentences(paused, [said('a', 'Un été, l’ÉTÉ', 'Rien')]));
  expect(find('ete').map((m) => m.span)).toEqual([
    [3, 6],
    [10, 13],
  ]);
  expect(find('e')).toEqual([]);
});

it('cuts a sentence at its unsure words and at what was searched', () => {
  const words = [
    [0, 1, 'Mme', 0],
    [1, 2, 'Vauquelin', 1],
  ] as [number, number, string, 0 | 1][];
  expect(piecesOf({ text: 'Mme Vauquelin.', words }, [[2, 7]])).toEqual([
    { text: 'Mm', unsure: false, found: false },
    { text: 'e ', unsure: false, found: true },
    { text: 'Vau', unsure: true, found: true },
    { text: 'quelin', unsure: true, found: false },
    { text: '.', unsure: false, found: false },
  ]);
});
