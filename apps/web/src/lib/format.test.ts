import { describe, expect, it } from 'vitest';
import { clock, dayName, duration, isWithheld, lastReason, phoneName, shareOf, waiting } from './format';
import { french } from './french';
import type { T } from './i18n';

const en: T = (text) => text;
const fr: T = (_, text) => french(text);

describe('French spaces', () => {
  it('sets a thin no-break space before high punctuation and inside quotation marks', () =>
    expect(french('« Vous êtes là ? » 12 % ; oui !')).toBe(
      '«\u202fVous êtes là\u202f?\u202f» 12\u202f% ; oui\u202f!'.replace(' ;', '\u202f;'),
    ));
  it('sets a full one before a colon', () =>
    expect(french('Touche 1 : ventes')).toBe('Touche 1\u00a0: ventes'));
  it('leaves times and addresses alone', () =>
    expect(french('12:30, https://a.fr?x=1')).toBe('12:30, https://a.fr?x=1'));
});

it('writes durations that cannot break', () => {
  expect(clock(3804)).toBe('1:03:24');
  expect(duration(125)).toBe('2\u00a0min\u00a005');
  expect(waiting(39 * 60)).toBe('39\u00a0min');
  expect(waiting(4 * 3600 + 15 * 60)).toBe('4\u00a0h\u00a015');
  expect(waiting(41 * 3600 + 16 * 60)).toBe('41\u00a0h');
  expect(waiting(48 * 3600)).toBeNull();
});

it('says that a number is withheld, whatever the carrier wrote', () => {
  for (const remote of ['anonymous', '+266696687', '', 'Restricted']) {
    expect(isWithheld(remote)).toBe(true);
    expect(phoneName(remote, 'FR', fr)).toBe('Numéro masqué');
  }
  expect(phoneName('+33639981234', 'FR', fr)).toBe('06 39 98 12 34');
  expect(phoneName('112', 'FR', fr)).toBe('112');
});

it('takes the most recent reason, whichever call it belongs to', () => {
  const calls = [
    { why: null, whyAt: null },
    { why: 'voicemail of Monday', whyAt: '2026-12-21T10:00:00.000Z' },
    { why: 'note written on Tuesday about an old call', whyAt: '2026-12-22T10:00:00.000Z' },
  ];
  expect(lastReason(calls)).toBe(calls[2]);
  expect(lastReason(calls.slice(0, 1))).toBeUndefined();
});

it('gives a percentage only when there are enough cases', () => {
  expect(shareOf(3, 8, fr, 'fr')).toBe('3 sur 8');
  expect(shareOf(23, 25, en, 'en')).toBe('92%');
});

it('names the days around today', () => {
  const inDays = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  expect(dayName(inDays(0), 'fr', fr)).toBe('aujourd’hui');
  expect(dayName(inDays(1), 'en', en)).toBe('tomorrow');
  expect(dayName(inDays(3), 'en', en)).toMatch(/day$/);
});
