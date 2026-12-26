import { expect, it } from 'vitest';
import { heights, silences, slices, speech, tracePath } from './trace';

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

it('separates a voice from the noise of the line, on both sides alone', () => {
  // A phone line hisses at 20 of 100. We only hear the echo of the customer, at 35.
  const them = [20, 20, 20, 20, 75, 80, 60, 80, 78, 20, 20, 20];
  const us = [5, 5, 5, 5, 30, 35, 20, 35, 33, 5, 5, 5];
  const [customer, echo] = speech([them, us]);
  expect(customer.map((v) => v > 0)).toEqual(them.map((v) => v > 20));
  expect(customer[5]).toBe(100);
  expect(customer[6]).toBeLessThan(customer[4]!);
  expect(echo.every((v) => v < 5)).toBe(true);
  expect(speech([[], []])).toEqual([[], []]);
});

it('finds where nobody speaks', () => {
  const them = [0, 0, 0, 50, 0, 0, 0, 0];
  const us = [0, 0, 0, 0, 0, 60, 0, 0];
  expect(silences([them, us], 2)).toEqual([
    [0, 3],
    [6, 8],
  ]);
  expect(silences([[]], 2)).toEqual([]);
});

it('draws somebody who says one word lower than somebody who talks all the time', () => {
  const [word, talk] = heights([100, 0, 0, 0, 100, 100, 100, 100], 2);
  expect(word).toBeGreaterThan(20);
  expect(word).toBeLessThan(60);
  expect(talk).toBe(100);
});
