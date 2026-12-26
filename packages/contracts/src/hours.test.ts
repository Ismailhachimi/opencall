import { describe, expect, it } from 'vitest';
import { type BusinessHours, formatPhone, isOpen, nextOpening, openRanges, toE164 } from './index.js';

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

describe('openRanges', () => {
  const total = (hours: BusinessHours | null, timezone: string, from: string, to: string) =>
    openRanges(hours, timezone, new Date(from), new Date(to)).reduce((sum, [a, b]) => sum + b - a, 0) /
    60_000;

  it('counts everything without hours', () =>
    expect(total(null, 'UTC', '2026-12-28T00:00Z', '2026-12-28T01:00Z')).toBe(60));
  it('skips lunch, nights and closed days', () => {
    expect(total(office, 'Europe/Paris', '2026-12-28T10:00Z', '2026-12-28T14:00Z')).toBe(120);
    expect(total(office, 'Europe/Paris', '2026-12-25T10:00Z', '2026-12-28T08:30Z')).toBe(30);
    expect(total(office, 'Europe/Paris', '2026-12-29T10:00Z', '2027-01-04T08:00Z')).toBe(0);
  });
  it('follows the change of clock', () => {
    const always: BusinessHours = { '7': [['00:00', '24:00']], '1': [['09:00', '10:00']] };
    // Sunday 29 March lasts 23 hours in Paris, Sunday 25 October 25 hours.
    expect(total(always, 'Europe/Paris', '2026-03-28T23:00Z', '2026-03-29T22:00Z')).toBe(23 * 60);
    expect(total(always, 'Europe/Paris', '2026-10-24T22:00Z', '2026-10-25T23:00Z')).toBe(25 * 60);
    expect(
      openRanges(always, 'Europe/Paris', new Date('2026-03-30T00:00Z'), new Date('2026-03-31T00:00Z')),
    ).toEqual([[Date.parse('2026-03-30T07:00Z'), Date.parse('2026-03-30T08:00Z')]]);
  });
  it('agrees with isOpen, minute by minute, in several time zones', () => {
    for (const timezone of ['Europe/Paris', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland']) {
      const [from, to] = [Date.parse('2026-12-27T11:07Z'), Date.parse('2026-12-29T17:00Z')];
      const ranges = openRanges(office, timezone, new Date(from), new Date(to));
      for (let at = from; at < to; at += 7 * 60_000) {
        const open = ranges.some(([a, b]) => at >= a && at < b);
        expect(open, `${timezone} ${new Date(at).toISOString()}`).toBe(
          isOpen(office, timezone, new Date(at)),
        );
      }
    }
  });
});

describe('nextOpening', () => {
  const next = (hours: BusinessHours | null, at: string) =>
    nextOpening(hours, 'Europe/Paris', new Date(at))?.toISOString() ?? null;
  const days: BusinessHours = {
    '1': [
      ['14:00', '18:00'],
      ['09:00', '12:00'],
    ],
    '5': [['09:00', '18:00']],
  };
  it('says nothing of a number that is open, or that never opens', () => {
    expect(next(null, '2026-12-28T10:00:00Z')).toBeNull();
    expect(next(days, '2026-12-28T10:00:00Z')).toBeNull();
    expect(next({}, '2026-12-28T10:00:00Z')).toBeNull();
  });
  it('finds the end of the lunch break, the next day, and the next week', () => {
    expect(next(days, '2026-12-28T11:30:00Z')).toBe('2026-12-28T13:00:00.000Z');
    expect(next(days, '2026-12-28T17:00:00Z')).toBe('2027-01-01T08:00:00.000Z');
    expect(next(days, '2027-01-01T17:00:00Z')).toBe('2027-01-04T08:00:00.000Z');
    expect(next({ '1': [['09:00', '10:00']] }, '2026-12-28T09:30:00Z')).toBe('2027-01-04T08:00:00.000Z');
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
