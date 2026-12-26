import type { TranscriptSegment } from '@opencall/contracts';
import { describe, expect, it } from 'vitest';
import type { Moment } from '../../common/sound.js';
import { asides, speakers, type TimedEvent } from './asides.js';
import { measure } from './metrics.js';

const spans = (voice: 'us' | 'them', ...seconds: Moment[]): TranscriptSegment[] =>
  seconds.map(([a, b]) => ({ voice, startMs: a * 1000, endMs: b * 1000, text: 'mot' }));
const part = (durationMs: number, segments: TranscriptSegment[], asides: Moment[] = [], offsetMs = 0) => ({
  offsetMs,
  durationMs,
  segments,
  asides,
});

describe('figures of a call, against answers worked out by hand', () => {
  it('a whole call with a hold', () => {
    const us = spans('us', [0, 10], [10.2, 20], [31, 50], [58, 70], [80, 90]);
    const them = spans('them', [5, 5.6], [20.5, 30], [49, 56], [95, 100]);
    us[0]!.text = Array(156).fill('mot').join(' ');
    expect(measure([part(104_000, [...us, ...them], [[70_000, 80_000]])])).toEqual({
      usMs: 61_000,
      themMs: 22_100,
      usLongestMs: 20_000, // the short "yes" at 5 s does not cut it
      themLongestMs: 9500,
      usWordsPerMin: 157,
      usInterrupts: 0,
      silenceMs: 9000, // 90 to 95 and 100 to 104, not the hold
      answerDelayMs: 2000,
    });
  });

  it('counts an interruption only when the other gives up', () => {
    const count = (us: Moment, them: Moment) =>
      measure([part(60_000, [...spans('us', us), ...spans('them', them)])])!.usInterrupts;
    expect(count([20, 40], [0, 21])).toBe(1);
    expect(count([10, 12], [0, 30])).toBe(0);
    expect(count([20.9, 40], [0, 21])).toBe(0);
  });

  it('a long talk is cut by a real reply', () => {
    const segments = [...spans('us', [0, 10], [11, 20]), ...spans('them', [9.5, 11])];
    expect(measure([part(20_000, segments)])!.usLongestMs).toBe(10_000);
  });

  it('two recordings with a pause between them: the pause is not a silence', () => {
    const first = part(10_000, spans('us', [0, 10]));
    const second = part(10_000, spans('them', [0, 10]), [], 60_000);
    expect(measure([first, second])).toMatchObject({ usMs: 10_000, themMs: 10_000, silenceMs: 0 });
  });

  it('gives nothing when voices are mixed, or nobody spoke', () => {
    expect(measure([part(1000, [{ voice: 'unknown', startMs: 0, endMs: 500, text: 'oui' }])])).toBeNull();
    expect(measure([part(1000, [])])).toBeNull();
  });
});

describe('moments when the two sides do not hear each other', () => {
  const start = new Date('2026-12-26T10:00:00Z');
  const event = (second: number, type: string, data = {}, actorId: string | null = 'ann'): TimedEvent => ({
    type,
    actorId,
    data,
    createdAt: new Date(start.getTime() + second * 1000),
  });
  const find = (...events: TimedEvent[]) => asides(events, start, 100_000);

  it('hold, before and after the recording started', () => {
    expect(find(event(-5, 'answered'), event(10, 'hold'), event(20, 'resume'))).toEqual([[10_000, 20_000]]);
    expect(find(event(90, 'hold'))).toEqual([[90_000, 100_000]]);
  });
  it('transfer after a talk, done or cancelled', () => {
    const warm = event(10, 'transfer.started', { mode: 'warm' });
    expect(
      find(warm, event(15, 'transfer.accepted', {}, 'bob'), event(40, 'transferred', {}, 'bob')),
    ).toEqual([[10_000, 40_000]]);
    expect(find(warm, event(30, 'transfer.cancelled'))).toEqual([[10_000, 30_000]]);
  });
  it('blind transfer refused: until the first agent answers again', () => {
    const blind = event(10, 'transfer.started', { mode: 'blind' });
    expect(find(blind, event(20, 'transfer.cancelled'), event(30, 'transferred'))).toEqual([
      [10_000, 30_000],
    ]);
  });
  it('knows whether a colleague took over', () => {
    const answered = event(0, 'answered');
    expect(speakers([event(0, 'started', {}, null), answered, event(30, 'transferred')]).size).toBe(1);
    expect(speakers([answered, event(30, 'transferred', {}, 'bob')]).size).toBe(2);
    // A colleague who refused never spoke with the caller.
    expect(speakers([answered, event(30, 'declined', {}, 'bob')]).size).toBe(1);
  });
});
