import { describe, expect, it } from 'vitest';
import { redactCards, redactSegments } from './cards.js';
import type { TranscriptSegment } from './conversation.js';

// Published test numbers of payment services: no account behind them.
describe('redactCards', () => {
  it.each([
    ['in one block', 'Ma carte est 4242424242424242 merci', 'Ma carte est •••• merci'],
    ['in groups', 'le numéro 4242 4242 4242 4242.', 'le numéro ••••.'],
    ['with dashes', '4242-4242-4242-4242', '••••'],
    ['with commas and full stops', 'alors 4242, 4242. 4242, 4242 voilà', 'alors •••• voilà'],
    ['15 digits', 'Amex 3782 822463 10005', 'Amex ••••'],
    ['with hesitations', '4242 euh 4242 et puis 4242 oui 4242', '••••'],
    [
      'French words, two by two',
      'quarante-deux quarante-deux quarante-deux quarante-deux quarante-deux quarante-deux quarante-deux quarante-deux',
      '••••',
    ],
    [
      'French words, four by four',
      'c’est quatre mille deux cent quarante-deux quatre mille deux cent quarante-deux 4242 4242 je crois',
      'c’est •••• je crois',
    ],
    [
      'digit by digit',
      'cinq cinq cinq cinq cinq cinq cinq cinq cinq cinq cinq cinq quatre quatre quatre quatre',
      '••••',
    ],
    ['English words', `my card is ${'four two '.repeat(8)}thanks`, 'my card is •••• thanks'],
    ['English doubles', `${'double five '.repeat(6)}double four double four`, '••••'],
    ['with its expiry date and code after', '4242 4242 4242 4242 12 27 123', '••••'],
    [
      'one digit misheard, but the word card was said',
      'numéro de carte 4242 4242 4242 4243',
      'numéro de carte ••••',
    ],
  ])('%s', (_, text, clean) => expect(redactCards(text)).toBe(clean));

  it.each([
    ['soixante-dix-sept', '77'],
    ['quatre-vingt-dix-neuf', '99'],
    ['quatre-vingt-un', '81'],
    ['soixante et onze', '71'],
    ['mille neuf cent douze', '1912'],
    ['dix-huit', '18'],
    ['zéro zéro sept', '007'],
    ['nonante-deux', '92'],
    ['forty two', '42'],
  ])('reads "%s" as %s', (words, digits) => {
    // Completed into a number that passes the check only if the words were read well.
    const missing = (d: string) =>
      Array.from({ length: 10 }, (_, i) => `${d}${i}`).find((n) => {
        const sum = [...n].reverse().reduce((s, c, i) => {
          const v = Number(c) * (i % 2 ? 2 : 1);
          return s + (v > 9 ? v - 9 : v);
        }, 0);
        return sum % 10 === 0;
      })!;
    const rest = missing(digits.padEnd(15, '8')).slice(digits.length);
    expect(redactCards(`${words} ${rest}`)).toBe('••••');
    const wrong = rest.slice(0, -1) + ((Number(rest.at(-1)) + 1) % 10);
    expect(redactCards(`${words} ${wrong}`)).not.toBe('••••');
  });

  it.each([
    ['le cryptogramme est 123', 'le cryptogramme est ••••'],
    ['Et le cryptogramme ? Oui, cent vingt-trois.', 'Et le cryptogramme ? Oui, ••••.'],
    ['le code de sécurité, un deux trois', 'le code de sécurité, ••••'],
    ['CVV 1234', 'CVV ••••'],
    ['the security code is four five six', 'the security code is ••••'],
    ['les trois chiffres au dos : 987', 'les trois chiffres au dos : ••••'],
    ['987, c’est le cryptogramme', '••••, c’est le cryptogramme'],
  ])('security code: %s', (text, clean) => expect(redactCards(text)).toBe(clean));

  it.each([
    'Rappelez-moi au 06 39 98 12 34 ou au 01 99 00 12 34',
    'La facture 2026-00123 fait 1 250 euros',
    'quatre-vingt-dix-neuf euros par mois pour douze mois',
    'Rendez-vous le 12 mars 2027 à 14 h 30',
    'We need 12 seats for 3 teams, one more in June',
    'commande 4242 4242 4242 4243',
    'il habite au 123 rue de la Paix',
    '',
  ])('leaves alone: %s', (text) => expect(redactCards(text)).toBe(text));
});

describe('redactSegments', () => {
  const say = (voice: 'us' | 'them', startMs: number, text: string, timed = true): TranscriptSegment => ({
    voice,
    startMs,
    endMs: startMs + 1000,
    text,
    ...(timed && {
      words: text.split(' ').map((w, i) => [startMs + i * 100, startMs + i * 100 + 90, w, 0]),
    }),
  });

  it('follows a number over several sentences, and gives the moments to silence', () => {
    const { segments, cut } = redactSegments([
      say('us', 0, 'Je vous écoute'),
      say('them', 1000, 'Alors 4242 4242'),
      say('us', 2000, "d'accord"),
      say('them', 3000, '4242 4242 merci'),
      say('us', 9000, 'C’est noté'),
    ]);
    expect(segments.map((s) => s.text)).toEqual([
      'Je vous écoute',
      'Alors ••••',
      "d'accord",
      '•••• merci',
      'C’est noté',
    ]);
    expect(segments[1]!.words!.map((w) => w[2])).toEqual(['Alors', '••••', '••••']);
    expect(JSON.stringify(segments)).not.toContain('4242');
    expect(cut).toEqual([
      [1100, 1290],
      [3000, 3190],
    ]);
  });

  it('is not fooled by somebody who repeats each group', () => {
    const { segments } = redactSegments(
      ['4111', '1111', '1111', '1111'].flatMap((group, i) => [
        say('them', i * 2000, group),
        say('us', i * 2000 + 1000, group),
      ]),
    );
    expect(JSON.stringify(segments)).not.toMatch(/\d{4}"/);
  });

  it('hears the question of one and the answer of the other', () => {
    const { segments } = redactSegments([
      say('us', 0, 'Et le cryptogramme ?'),
      say('them', 1000, '123', false),
    ]);
    expect(segments[1]!.text).toBe('••••');
  });

  it('silences the whole sentence when words have no time', () => {
    const { cut } = redactSegments([say('them', 5000, 'voici 4242424242424242', false)]);
    expect(cut).toEqual([[5000, 6000]]);
  });
});
