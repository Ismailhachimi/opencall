import { expect, it } from 'vitest';
import { updateNumberInput } from './inputs.js';

it('a share of calls is never nearly all of them: that is for an owner to decide', () => {
  const share = (recordPercent: number) =>
    updateNumberInput.safeParse({ recordMode: 'sample', recordPercent }).success;
  expect([1, 50, 51, 100].map(share)).toEqual([true, true, false, false]);
});
