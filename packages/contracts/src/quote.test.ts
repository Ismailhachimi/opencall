import { describe, expect, it } from 'vitest';
import { holdsQuote, languageOf } from './quote.js';

it('tells French from English', () => {
  expect(languageOf('Quel est le prix de la formule pour les restaurants ?')).toBe('fr');
  expect(languageOf('What is the price of the plan for restaurants?')).toBe('en');
  expect(languageOf('iPad')).toBeNull();
});

describe('a quote', () => {
  const page =
    'La formule **Pro** coûte 99 € par mois.\n\n| Essai | 14 jours |\n\nL’installation est « offerte ».';

  it('is found whatever the signs around the words', () => {
    for (const quote of [
      'La formule Pro coûte 99 € par mois',
      '"la formule pro coûte 99\u00a0€"',
      'Essai | 14 jours',
      'L\'installation est "offerte"',
      '99 €',
    ]) {
      expect(holdsQuote(page, quote), quote).toBe(true);
    }
  });

  it('is refused when it is changed, cut inside a word, or proves nothing', () => {
    for (const quote of [
      'La formule Pro coûte 89 € par mois',
      '9 €',
      'La formule',
      'ormule Pro coûte',
      '',
      '1',
    ]) {
      expect(holdsQuote(page, quote), quote).toBe(false);
    }
  });
});
