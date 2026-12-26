import { expect, test } from 'vitest';
import { betterZones, likelyCountry } from './countries';

test('the clock wins over the language, which wins over nothing', () => {
  expect(likelyCountry('Europe/Paris', ['en-US'])).toBe('FR');
  expect(likelyCountry('Etc/UTC', ['en', 'en-GB'])).toBe('GB');
  expect(likelyCountry('Etc/UTC', ['en', 'ja-JP'])).toBe('FR');
});

test('a clock is proposed when the one in use does not fit the country', () => {
  expect(betterZones('MA', 'Europe/Paris', true)).toEqual(['Africa/Casablanca']);
  expect(betterZones('MA', 'Europe/Paris', false), 'saved like this before').toEqual(['Africa/Casablanca']);
  expect(betterZones('FR', 'Europe/Paris', true)).toEqual([]);
  expect(betterZones('US', 'Europe/Paris', true).length).toBeGreaterThan(3);
  // Detroit is in the United States and not in our list: nobody is asked about it.
  expect(betterZones('US', 'America/Detroit', false)).toEqual([]);
  expect(betterZones('FR', 'Etc/UTC', true)).toEqual(['Europe/Paris']);
});
