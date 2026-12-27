import { expect, it } from 'vitest';
import { recordingGap } from './index.js';

it('says what is missing on a number before its calls can be recorded', () => {
  const all = { recordMode: 'all' as const, hasNotice: true };
  expect(recordingGap(all)).toBeNull();
  expect(recordingGap({ ...all, hasNotice: false })).toBe('notice');
  expect(recordingGap({ ...all, hasNotice: false, direction: 'outbound' })).toBeNull();
  expect(recordingGap({ ...all, recordMode: 'manual', hasNotice: false })).toBeNull();
  expect(recordingGap({ ...all, recordMode: 'off' })).toBe('off');
});
