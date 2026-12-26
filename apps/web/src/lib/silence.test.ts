import type { RecordingView } from '@opencall/contracts';
import { expect, it } from 'vitest';
import { silenceOf } from './silence';

const call = {
  answeredAt: '2026-01-05T10:00:00Z' as string | null,
  endedAt: '2026-01-05T10:05:00Z' as string | null,
  capture: 'recording' as const,
  hasRecording: false,
  recordings: [] as RecordingView[],
};
const recording = (status: RecordingView['status']) => ({ status }) as RecordingView;

it('says why nothing can be heard', () => {
  expect(silenceOf({ ...call, recordings: [recording('ready'), recording('failed')] })).toBeNull();
  expect(silenceOf({ ...call, endedAt: null })).toBe('live');
  expect(silenceOf({ ...call, recordings: [recording('recording')] })).toBe('preparing');
  expect(silenceOf({ ...call, recordings: [recording('failed')] })).toBe('failed');
  expect(silenceOf({ ...call, hasRecording: true })).toBe('reserved');
  expect(silenceOf({ ...call, capture: 'refused' })).toBe('refused');
  expect(silenceOf({ ...call, capture: 'none' })).toBe('not_recorded');
  expect(silenceOf({ ...call, capture: 'none', answeredAt: null })).toBe('never_answered');
  expect(silenceOf({ ...call, capture: 'eligible' })).toBe('not_told');
  expect(silenceOf(call)).toBe('deleted');
});
