import type { CoachingAdvice, CoachingView } from '@opencall/contracts';
import { describe, expect, it } from 'vitest';
import { toLines } from '../lines.js';
import { type AdviceOutput, adviceRequest, toAdvice } from './advice.js';
import { average, lessons } from './coaching.js';

const segment = (voice: 'us' | 'them', startMs: number, text: string) => ({
  voice,
  startMs,
  endMs: startMs + 3000,
  text,
});
const lines = toLines([
  {
    recordingId: 'r',
    segments: [
      segment('us', 0, 'Quel est votre besoin exactement ?'),
      segment('them', 4000, 'Il nous faut dix licences pour mars.'),
    ],
  },
]);
type Item = AdviceOutput['advice'][number];
const item = (change: Partial<Item> = {}): Item => ({
  evidence: { line: 1, quote: 'Quel est votre besoin exactement' },
  kind: 'try',
  skill: 'discovery',
  title: 'T',
  observation: 'O',
  suggestion: 'S',
  page: null,
  ...change,
});

describe('advice', () => {
  it('is at most three pieces, with one thing to do again', () => {
    const again = item({ kind: 'again' });
    const kept = toAdvice({ advice: [again, again, item(), item(), item()] }, lines, []);
    expect(kept.map((a) => a.kind)).toEqual(['again', 'try', 'try']);
    expect(kept.every((a) => a.feedback === null && a.documentId === null)).toBe(true);
  });
  it('needs a proof, and praise needs our own words', () => {
    const invented = item({ evidence: { line: 1, quote: 'vous avez raison sur ce point' } });
    const theirs = { line: 2, quote: 'Il nous faut dix licences' };
    expect(toAdvice({ advice: [invented] }, lines, [])).toEqual([]);
    expect(toAdvice({ advice: [item({ kind: 'again', evidence: theirs })] }, lines, [])).toEqual([]);
    expect(toAdvice({ advice: [item({ evidence: theirs })] }, lines, [])).toHaveLength(1);
    const { accept } = adviceRequest(lines, 4, { text: '', pages: [] }, 'fr');
    expect(accept!({ advice: [invented, invented, item()] })).toBe(false);
    expect(accept!({ advice: [] })).toBe(true);
  });
});

describe('progress', () => {
  const now = Date.parse('2026-01-31T00:00:00Z');
  const note = (day: string, ...advice: Partial<CoachingAdvice>[]): CoachingView => ({
    callId: day,
    status: 'done',
    reason: null,
    metrics: null,
    at: `${day}T10:00:00Z`,
    who: 'x',
    advice: advice.map((a) => ({
      ...toAdvice({ advice: [item()] }, lines, [])[0]!,
      ...a,
    })),
  });
  it('gives one thing to work on, from the last month, without what the person refused', () => {
    const { focus, acquired } = lessons(
      [
        note('2026-01-30', { skill: 'price' }, { skill: 'opening', feedback: 'disagree' }),
        note('2026-01-20', { skill: 'price' }, { skill: 'opening', feedback: 'disagree' }),
        note('2026-01-19', { skill: 'opening' }, { skill: 'listening', kind: 'again' }),
        note('2025-11-02', { skill: 'opening' }, { skill: 'listening', kind: 'again' }),
      ],
      now,
    );
    expect(focus?.skill).toBe('price');
    expect(focus?.moments.map((m) => m.callId)).toEqual(['2026-01-30', '2026-01-20']);
    expect(acquired).toEqual([{ skill: 'listening', count: 2 }]);
  });
  it('is empty at first', () => expect(lessons([], now)).toEqual({ focus: null, acquired: [] }));
  it('averages what is known', () => {
    const m = {
      usShare: 0.4,
      usLongestMs: 10,
      themLongestMs: 10,
      usWordsPerMin: null,
      usInterrupts: 1,
      silenceMs: 0,
      answerDelayMs: 100,
    };
    expect(average([])).toBeNull();
    expect(average([m, { ...m, usShare: 0.6, usWordsPerMin: 150, usInterrupts: 0 }])).toMatchObject({
      usShare: 0.5,
      usWordsPerMin: 150,
      usInterrupts: 0.5,
    });
  });
});
