import { expect, it } from 'vitest';
import { mondayOf, presentWeek, shiftWeek, weekName, weekOf } from './week';

it('goes from a day to its week and back, over the ends of years', () => {
  expect(mondayOf('2026-W51')).toBe('2026-12-14');
  expect(weekOf('2026-12-20')).toBe('2026-W51');
  // 2026 has 53 weeks, and the first days of 2027 belong to it.
  expect(weekOf('2027-01-03')).toBe('2026-W53');
  expect(shiftWeek('2026-W53', 1)).toBe('2027-W01');
  expect(shiftWeek('2027-W01', -1)).toBe('2026-W53');
  // 29 December 2025 is already in the first week of 2026.
  expect(weekOf('2025-12-29')).toBe('2026-W01');
  for (let week = '2020-W01'; week < '2030-W01'; week = shiftWeek(week, 1))
    expect(weekOf(mondayOf(week))).toBe(week);
});

it('knows that Monday comes sooner in Auckland', () => {
  const now = new Date('2026-12-20T15:00:00Z');
  expect(presentWeek('Europe/Paris', now)).toBe('2026-W51');
  expect(presentWeek('Pacific/Auckland', now)).toBe('2026-W52');
});

it('names a week', () => {
  expect(weekName('2026-W51', 'fr')).toBe('14 au 20 décembre 2026');
  expect(weekName('2026-W53', 'fr')).toBe('28 décembre au 3 janvier 2027');
  expect(weekName('2027-W22', 'fr')).toBe('31 mai au 6 juin 2027');
  expect(weekName('2026-W23', 'fr')).toBe('1er au 7 juin 2026');
  expect(weekName('2026-W44', 'fr')).toBe('26 octobre au 1er novembre 2026');
  expect(weekName('2026-W51', 'en').replaceAll(/\s/g, ' ')).toBe('December 14 – 20, 2026');
});
