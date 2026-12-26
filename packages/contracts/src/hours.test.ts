import { describe, expect, it } from 'vitest';
import { formatPhone, isOpen, toE164 } from './index.js';

const office = {
  '1': [
    ['09:00', '12:00'],
    ['14:00', '18:00'],
  ] as [string, string][],
};
const monday = (utc: string) => new Date(`2026-12-28T${utc}:00Z`); // Paris is UTC+1 in winter.

describe('isOpen', () => {
  it('is always open without hours', () => expect(isOpen(null, 'Europe/Paris')).toBe(true));
  it('reads the hours in the timezone of the number', () => {
    expect(isOpen(office, 'Europe/Paris', monday('08:00'))).toBe(true);
    expect(isOpen(office, 'UTC', monday('08:00'))).toBe(false);
  });
  it('closes at lunch, and exactly at the end of a range', () => {
    expect(isOpen(office, 'Europe/Paris', monday('12:00'))).toBe(false);
    expect(isOpen(office, 'Europe/Paris', monday('16:59'))).toBe(true);
    expect(isOpen(office, 'Europe/Paris', monday('17:00'))).toBe(false);
  });
  it('is closed on days without hours', () => {
    expect(isOpen(office, 'Europe/Paris', new Date('2026-12-29T10:00:00Z'))).toBe(false);
  });
  it('understands 24:00 as the end of the day', () => {
    expect(isOpen({ '1': [['00:00', '24:00']] }, 'UTC', monday('23:59'))).toBe(true);
  });
});

describe('phone numbers', () => {
  it('reads local and international forms', () => {
    expect(toE164('06 12 34 56 78', 'FR')).toBe('+33612345678');
    expect(toE164('+1 (415) 555-2671', 'FR')).toBe('+14155552671');
  });
  it('refuses what is not a number', () => {
    expect(toE164('hello', 'FR')).toBeNull();
    expect(toE164('12', 'FR')).toBeNull();
  });
  it('shows home numbers the local way', () => {
    expect(formatPhone('+33612345678', 'FR')).toBe('06 12 34 56 78');
    expect(formatPhone('+33612345678', 'US')).toBe('+33 6 12 34 56 78');
  });
});
