import { afterEach, describe, expect, it, vi } from 'vitest';
import { french } from '@/lib/french';
import type { Language, T } from '@/lib/i18n';
import { answer, closedUntil } from './answer';

const fr: T = (_, text) => french(text);
const en: T = (text) => text;
const plain = (text: string) => text.replaceAll(/\s/g, ' ');
afterEach(() => vi.unstubAllGlobals());

describe('the answer of the live page', () => {
  it('says who can answer only when somebody can ring', () => {
    expect(plain(answer(0, 3, fr))).toBe('Personne n’attend. 3 personnes peuvent répondre.');
    expect(plain(answer(0, 3, fr, 'Fermé jusqu’à demain 9 h.'))).toBe(
      'Personne n’attend. Fermé jusqu’à demain 9 h.',
    );
    expect(plain(answer(1, 1, en, 'Closed until tomorrow 9:00.')), 'a call that came before').toBe(
      '1 call is waiting. 1 person can answer. Closed until tomorrow 9:00.',
    );
  });

  it('names the next opening on a clock of the organization', () => {
    vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' });
    // Friday, half past midnight in Paris, still Thursday in London.
    const now = new Date('2026-12-24T23:30:00Z');
    const until = (at: string | null, language: Language = 'fr', timezone = 'Europe/Paris') =>
      plain(closedUntil(at, timezone, language === 'fr' ? fr : en, language, now));
    expect(until('2026-12-25T08:00:00Z')).toBe('Fermé jusqu’à 9 h.');
    expect(until('2026-12-25T08:00:00Z', 'en', 'Europe/London')).toBe('Closed until tomorrow 8 AM.');
    expect(until('2026-12-26T07:30:00Z')).toBe('Fermé jusqu’à demain 8 h 30.');
    expect(until('2026-12-28T08:00:00Z')).toBe('Fermé jusqu’à lundi 9 h.');
    expect(until('2026-12-28T13:30:00Z', 'en')).toBe('Closed until Monday 2:30 PM.');
    expect(until(null)).toBe('Tous les numéros sont fermés.');
  });
});
