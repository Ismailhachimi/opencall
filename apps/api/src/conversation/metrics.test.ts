import { describe, expect, it } from 'vitest';
import { toLines } from './lines.js';
import { measure, speechOf, subtract } from './metrics.js';

const s = (from: number, to: number) => ({ startMs: from * 1000, endMs: to * 1000 });

describe('measure', () => {
  // Worked out by hand.
  const m = measure({
    us: [s(0, 10), s(10.2, 20), s(31, 50), s(58, 70), s(80, 90)],
    them: [s(5, 5.6), s(20.5, 30), s(49, 56), s(95, 100)],
    usWords: 160,
    holds: [s(70, 80)],
    durationMs: 104_000,
  });
  it('shares the time between the two people', () => {
    expect([m.usMs, m.themMs]).toEqual([61_000, 22_100]);
    expect(m.usWordsPerMin).toBe(157);
  });
  it('does not let a short "yes" cut a turn', () => expect(m.usLongestMs).toBe(20_000));
  it('counts who interrupts', () => {
    expect(m.usInterrupts).toBe(0);
    const cut = measure({ us: [s(5, 12)], them: [s(0, 6)], usWords: 9, holds: [], durationMs: 12_000 });
    expect(cut.usInterrupts).toBe(1);
    expect(cut.usWordsPerMin).toBeNull();
  });
  it('does not count a hold as a silence', () => expect(m.silenceMs).toBe(9000));
  it('takes the middle of the delays before our answers', () => expect(m.answerDelayMs).toBe(2000));
  it('survives a call where nobody speaks', () => {
    expect(measure({ us: [], them: [], usWords: 0, holds: [], durationMs: 0 })).toMatchObject({
      usMs: 0,
      answerDelayMs: null,
    });
  });
});

it('takes holes out of spans', () => {
  expect(subtract([s(0, 10)], [s(2, 3), s(9, 12)])).toEqual([s(0, 2), s(3, 9)]);
});

it('puts the parts of a paused recording one after the other', () => {
  const say = (recordingId: string, voice: 'us' | 'them') => ({
    recordingId,
    segments: [{ voice, startMs: 0, endMs: 4000, text: 'un deux trois quatre' }],
  });
  const start = new Date('2026-01-05T10:00:00Z');
  const at = (seconds: number) => new Date(start.getTime() + seconds * 1000);
  const speech = speechOf(
    toLines([say('a', 'us'), say('b', 'them')]),
    [
      { recordingId: 'a', startedAt: start, durationMs: 20_000 },
      { recordingId: 'b', startedAt: at(60), durationMs: 5000 },
    ],
    [{ from: at(10), to: at(20) }],
  );
  expect(speech.them[0]!.startMs).toBe(30_000);
  expect(speech.holds).toContainEqual(s(10, 20));
  // 4 to 10 seconds: nobody. The rest is a hold, or the pause between the two parts.
  expect(measure(speech)).toMatchObject({ usMs: 4000, themMs: 4000, silenceMs: 6000 });
});
