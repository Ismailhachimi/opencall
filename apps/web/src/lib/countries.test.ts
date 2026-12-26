import { expect, test } from 'vitest';
import { likelyCountry } from './countries';

test('the clock wins over the language, which wins over nothing', () => {
  expect(likelyCountry('Europe/Paris', ['en-US'])).toBe('FR');
  expect(likelyCountry('Etc/UTC', ['en', 'en-GB'])).toBe('GB');
  expect(likelyCountry('Etc/UTC', ['en', 'ja-JP'])).toBe('FR');
});
