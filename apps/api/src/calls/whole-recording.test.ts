import { expect, it } from 'vitest';
import { breaksOf, layOut, musicIn } from './whole-recording.js';

const start = Date.parse('2026-01-05T10:00:00Z');
const at = (second: number) => new Date(start + second * 1000);
const event = (second: number, type: string) => ({ type, actorId: 'ann', data: {}, createdAt: at(second) });

it('places the parts by the clock, with silence between them', () => {
  const parts = [
    { startedAt: at(0), durationMs: 10_000 },
    { startedAt: at(15), durationMs: 5000 },
    // Begun a little before the end of the one before.
    { startedAt: at(19), durationMs: 2000 },
  ];
  expect(layOut(parts)).toEqual({ from: [0, 15_000, 20_000], gaps: [[10_000, 15_000]], durationMs: 22_000 });
  expect(
    layOut([
      { startedAt: at(0), durationMs: 1000 },
      { startedAt: null, durationMs: 1000 },
    ]),
  ).toBeNull();
});

it('goes on until they hung up, when they were waiting', () => {
  const parts = [{ startedAt: at(0), durationMs: 10_000 }];
  expect(layOut(parts, at(25))).toEqual({ from: [0], gaps: [[10_000, 25_000]], durationMs: 25_000 });
  expect(layOut(parts, at(10.4)), 'the recorder was only slow to stop').toMatchObject({ gaps: [] });
});

it('puts the music where nothing was recorded, from the place it had reached', () => {
  const holds: [number, number][] = [
    [9000, 15_000],
    [40_000, 50_000],
  ];
  const gaps: [number, number][] = [
    [10_000, 16_000],
    [20_000, 22_000],
  ];
  expect(musicIn(gaps, holds)).toEqual([{ fromMs: 10_000, toMs: 15_000, skipMs: 1000 }]);
});

it('tells a hold from a pause, and how long the hold lasted', () => {
  const gaps: [number, number][] = [
    [10_000, 16_000],
    [30_000, 34_000],
  ];
  const whole = { gaps, startedAt: at(0), durationMs: 60_000 };
  expect(breaksOf(whole, [event(9.8, 'hold'), event(15, 'resume')])).toEqual([
    { why: 'hold', fromMs: 10_000, toMs: 16_000, lengthMs: 5200 },
    { why: 'pause', fromMs: 30_000, toMs: 34_000, lengthMs: 4000 },
  ]);
});
