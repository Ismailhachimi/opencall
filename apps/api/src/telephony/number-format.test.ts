import { describe, expect, it } from 'vitest';
import { fromCarrier, spellings, toCarrier } from './number-format.js';

const EXAMPLES = [
  ['FR', '+33612345678', '0612345678'],
  ['FR', '+33199001001', '0199001001'],
  ['BE', '+32470123456', '0470123456'],
  ['BE', '+3225550123', '025550123'],
  ['CH', '+41791234567', '0791234567'],
  ['CH', '+41445550123', '0445550123'],
  ['MA', '+212612345678', '0612345678'],
  ['MA', '+212522345678', '0522345678'],
] as const;

describe.each(EXAMPLES)('%s %s', (country, e164, national) => {
  const digits = e164.slice(1);
  it.each([e164, `00${digits}`, digits, national])('is read from %s', (written) => {
    expect(fromCarrier(written, country)).toBe(e164);
    // As LiveKit reports it.
    expect(fromCarrier(`+${written.replace('+', '')}`, country)).toBe(e164);
  });
  it('is written the way the carrier wants', () => {
    expect(toCarrier(e164, 'e164', country)).toBe(e164);
    expect(toCarrier(e164, '00', country)).toBe(`00${digits}`);
    expect(toCarrier(e164, 'national', country)).toBe(national);
  });
  it('rings however the carrier writes it', () => {
    expect(spellings(e164, country, true)).toEqual([e164, `00${digits}`, national]);
    expect(spellings(e164, country, false)).toEqual([e164, `00${digits}`]);
  });
});

it('calls abroad keep their country, whatever the format', () => {
  expect(toCarrier('+32470123456', 'national', 'FR')).toBe('0032470123456');
  expect(toCarrier('+33612345678', 'national', 'CH')).toBe('0033612345678');
  expect(toCarrier('+33612345678', 'national', 'MA')).toBe('0033612345678');
  expect(fromCarrier('0032470123456', 'FR')).toBe('+32470123456');
  expect(fromCarrier('41791234567', 'BE')).toBe('+41791234567');
});
it('a hidden caller is not a number', () => {
  for (const written of ['anonymous', '+anonymous', '', 'Restricted'])
    expect(fromCarrier(written)).toBeNull();
});
