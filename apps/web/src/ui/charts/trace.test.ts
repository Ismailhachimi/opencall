import { expect, it } from 'vitest';
import { slices, tracePath } from './trace';

it('keeps the loudest moment of each slice', () => {
  expect(slices([1, 9, 2, 3, 0, 5], 3)).toEqual([9, 3, 5]);
  expect(slices([4, 8], 4)).toEqual([4, 4, 8, 8]);
  expect(slices([], 10)).toEqual([]);
});

it('draws the customer above the line, us below, and nothing for silence', () => {
  expect(tracePath([100, 0, 100], 20, 10, 'up')).toBe('M1 19v-10M7 19v-10');
  expect(tracePath([100], 20, 10, 'down')).toBe('M1 21v10');
  expect(tracePath([100], 20, 10, 'both')).toBe('M1 10v20');
});
