import { expect, test } from 'vitest';
import {
  callingCode,
  examplePhone,
  nationalPhone,
  phoneCountries,
  phoneCountry,
  readPhone,
  toE164,
} from './phone.js';

test.each([
  ['06 58 39 90 38', 'FR', 'FR', '+33658399038'],
  ['020 7946 0123', 'GB', 'GB', '+442079460123'],
  // A prefix that is written wins over the country that was chosen.
  ['+44 20 7946 0123', 'FR', 'GB', '+442079460123'],
  ['0044 20 7946 0123', 'FR', 'GB', '+442079460123'],
  // Not whole yet, or not a number that can be called.
  ['06 58', 'FR', 'FR', null],
  ['+4', 'FR', 'FR', null],
  ['112', 'FR', 'FR', null],
])('"%s" typed with %s chosen is a number of %s', (typed, chosen, country, e164) => {
  expect(readPhone(typed, chosen)).toEqual({ country, e164 });
});

test('a country has its prefix, and a number its own way of being written', () => {
  expect(callingCode('FR')).toBe('+33');
  expect(callingCode('XX')).toBe('');
  expect(nationalPhone('+33658399038')).toBe('06 58 39 90 38');
});

test('an example is a number that can be written in its country', () => {
  for (const country of phoneCountries()) expect(toE164(examplePhone(country)), country).toBeTruthy();
  for (const country of ['FR', 'GB', 'MA', 'DE']) expect(phoneCountry(examplePhone(country))).toBe(country);
});
