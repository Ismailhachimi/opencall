import { expect, it } from 'vitest';
import { mayCallOnServerAccount } from './allowance.js';

it.each([
  ['+33142000000', true, 'landline'],
  ['+33612345678', true, 'mobile'],
  ['+33899000000', false, 'premium'],
  ['+442079460000', false, 'another country'],
  ['+262262000000', false, 'overseas, billed at another price'],
  ['+3312', false, 'not a number'],
])('%s: %s (%s)', (number, allowed) => {
  expect(mayCallOnServerAccount(number, ['FR'])).toBe(allowed);
});
