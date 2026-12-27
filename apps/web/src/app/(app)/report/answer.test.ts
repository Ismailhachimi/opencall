import type { WeeklyReport } from '@opencall/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { french } from '@/lib/french';
import { hourName, localeOf, type T } from '@/lib/i18n';
import { answer } from './answer';
import { peakDay, peakOf } from './peak';

const fr: T = (_, text) => french(text);
const en: T = (text) => text;
type Grid = WeeklyReport['answered']['grid'];

/** [answered, missed] while open: the week before, then this one. */
function report({
  lost = {},
  open = [
    [0, 0],
    [0, 0],
  ],
  grid = [],
  dialled = 0,
  reached = 0,
  running = false,
}: {
  lost?: Partial<Record<'sameDay' | 'later' | 'tried' | 'untried' | 'hidden', number>>;
  open?: [[number, number], [number, number]];
  grid?: Grid;
  dialled?: number;
  reached?: number;
  running?: boolean;
}): WeeklyReport {
  const l = { sameDay: 0, later: 0, tried: 0, untried: 0, hidden: 0, requests: 0, ...lost };
  return {
    week: '2026-W51',
    from: '',
    to: '',
    running,
    conversationSec: 60,
    volume: {
      received: { value: 0, previous: 0 },
      placed: { value: 0, previous: 0 },
      waitSec: { value: null, previous: null },
      talkSec: { value: null, previous: null },
      onHoldSec: { value: null, previous: null },
      onHold: { value: 0, previous: 0 },
      leftOnHold: { value: 0, previous: 0 },
    },
    lost: {
      ...l,
      people: { value: l.sameDay + l.later + l.tried + l.untried, previous: 0 },
      toCallBack: 0,
      unowned: 0,
      oldest: [],
    },
    answered: {
      weeks: open.map(([answered, missed], i) => ({ week: `2026-W5${i}`, answered, missed })),
      grid,
      openHours: { from: 9, to: 18, weekdays: [1, 2, 3, 4, 5] },
    },
    reach: { weeks: [{ week: '2026-W51', dialled, reached }], usual: null },
    topics: null,
    nextSteps: null,
    sentiment: null,
    people: [],
    toHear: [],
  };
}
/** The language and the clock of the browser. */
const browser = (...languages: string[]) => vi.stubGlobal('navigator', { languages, language: languages[0] });
afterEach(() => vi.unstubAllGlobals());
/** No-break spaces read as spaces here. */
const say = (r: WeeklyReport, language: 'fr' | 'en' = 'fr') =>
  answer(r, language === 'fr' ? fr : en, language).replaceAll(/\s/g, ' ');
const cell = (weekday: number, hour: number, missed: number) => ({
  weekday,
  hour,
  missed,
  calls: missed + 5,
});

describe('the first sentence, about the people we missed', () => {
  it.each([
    [{ untried: 1, sameDay: 3 }, '1 personne n’a jamais été rappelée.'],
    [{ untried: 3 }, '3 personnes n’ont jamais été rappelées.'],
    [{ tried: 1 }, 'La seule personne manquée a été rappelée, sans succès pour l’instant.'],
    [{ tried: 1, later: 2 }, 'Personne n’a été oublié, mais 1 personne n’a pas encore été jointe.'],
    [{ tried: 2 }, 'Personne n’a été oublié, mais 2 personnes n’ont pas encore été jointes.'],
    [{ sameDay: 1 }, 'La seule personne manquée a été jointe le jour même.'],
    [{ later: 1 }, 'La seule personne manquée a été jointe plus tard.'],
    [{ sameDay: 2 }, 'Les 2 personnes manquées ont été jointes le jour même.'],
    [{ later: 4 }, 'Les 4 personnes manquées ont toutes été jointes plus tard.'],
    [{ later: 4, sameDay: 5 }, 'Les 9 personnes manquées ont toutes été jointes, dont 5 le jour même.'],
    [{ hidden: 1 }, 'Vous avez manqué 1 appel, d’un numéro masqué impossible à rappeler.'],
    [{ hidden: 2 }, 'Vous avez manqué 2 appels, tous de numéros masqués impossibles à rappeler.'],
  ])('%o', (lost, expected) => {
    expect(
      say(
        report({
          lost,
          open: [
            [0, 0],
            [1, 0],
          ],
        }),
      ),
    ).toBe(`${expected} Le seul appel reçu pendant l’ouverture a eu une réponse.`);
  });

  it('says it in English, with the same care for one and two', () => {
    const first = (lost: object) => say(report({ lost }), 'en').split('. ')[0];
    expect(first({ untried: 1 })).toBe('1 person was never called back');
    expect(first({ untried: 2 })).toBe('2 people were never called back');
    expect(first({ sameDay: 2 })).toBe('Both people you missed were reached the same day');
    expect(first({ sameDay: 1, later: 2 })).toBe(
      'All 3 people you missed were reached, 1 of them the same day',
    );
  });
});

describe('weeks that look alike', () => {
  it('without any call', () => {
    expect(say(report({}))).toBe('Aucun appel cette semaine-là.');
    expect(say(report({ running: true }))).toBe('Aucun appel depuis lundi.');
  });
  it('with outgoing calls only', () => {
    expect(say(report({ dialled: 40, reached: 18 }))).toBe(
      'Personne ne vous a appelé cette semaine-là. Vous avez appelé 40 personnes et parlé avec 18.',
    );
    expect(say(report({ dialled: 1, running: true }))).toBe(
      'Personne ne vous a appelé depuis lundi. Vous avez appelé 1 personne, sans conversation.',
    );
  });
  it('without a missed call', () => {
    const open: [[number, number], [number, number]] = [
      [30, 2],
      [31, 0],
    ];
    expect(say(report({ open }))).toBe(
      'Vous n’avez manqué personne. Les 31 appels reçus pendant l’ouverture ont tous eu une réponse.',
    );
    expect(say(report({ open, running: true }))).toMatch(/^Vous n’avez manqué personne depuis lundi\./);
  });
  it('with calls outside opening hours only', () => {
    expect(say(report({ lost: { untried: 2 } }))).toBe(
      '2 personnes n’ont jamais été rappelées. Les appels sont arrivés en dehors des heures d’ouverture.',
    );
  });
});

describe('the second sentence, about what to change', () => {
  const second = (r: Parameters<typeof report>[0], language: 'fr' | 'en' = 'fr') =>
    say(report({ lost: { untried: 3 }, ...r }), language).replace(/^.*?\. /, '');
  const noon = [1, 2, 3, 4, 5].flatMap((d) => [cell(d, 12, 3), cell(d, 13, 2), cell(d, 16, 1)]);

  it('tells of a fall before anything else, and never while the week runs', () => {
    const open: [[number, number], [number, number]] = [
      [91, 9],
      [78, 22],
    ];
    expect(second({ open, grid: noon })).toBe(
      'Vous avez répondu à 78 % des appels, contre 91 % la semaine d’avant.',
    );
    expect(second({ open, grid: noon, running: true })).toBe(
      'Sur quatre semaines, 83 % des appels manqués tombent entre 12 h et 14 h.',
    );
  });
  it('names the day when one stands apart', () => {
    browser('en-GB');
    const grid = [...noon, cell(2, 12, 12), cell(2, 13, 9)];
    expect(
      second({
        open: [
          [40, 4],
          [40, 4],
        ],
        grid,
      }),
    ).toBe('Sur quatre semaines, c’est le mardi entre 12 h et 14 h que vous manquez le plus d’appels.');
    expect(
      second(
        {
          open: [
            [40, 4],
            [40, 4],
          ],
          grid,
        },
        'en',
      ),
    ).toBe('Over four weeks, you miss the most calls on Tuesdays, between 12:00 and 14:00.');
  });
  it('writes no percentage under twenty cases', () => {
    const grid = [cell(1, 12, 3), cell(2, 12, 3), cell(3, 12, 3), cell(4, 9, 3)];
    expect(
      second({
        open: [
          [5, 1],
          [5, 3],
        ],
        grid,
      }),
    ).toBe('Sur quatre semaines, 9 de vos 12 appels manqués tombent entre 11 h et 13 h.');
    expect(
      second({
        open: [
          [0, 0],
          [5, 3],
        ],
      }),
    ).toBe('5 appels sur 8 ont eu une réponse pendant l’ouverture.');
    expect(
      second({
        open: [
          [0, 0],
          [1, 3],
        ],
      }),
    ).toBe('1 appel sur 4 a eu une réponse pendant l’ouverture.');
    expect(
      second({
        open: [
          [0, 0],
          [0, 3],
        ],
      }),
    ).toBe('Aucun des 3 appels reçus pendant l’ouverture n’a eu de réponse.');
    expect(
      second({
        open: [
          [0, 0],
          [0, 1],
        ],
      }),
    ).toBe('Le seul appel reçu pendant l’ouverture est resté sans réponse.');
  });
  it('does not round 299 of 300 up to all of them', () => {
    expect(
      second({
        open: [
          [299, 1],
          [299, 1],
        ],
      }),
    ).toBe('Vous avez répondu à 99 % des appels reçus pendant l’ouverture.');
  });
  it('sees no pattern in a few calls, or in calls spread over the day', () => {
    expect(peakOf([cell(1, 12, 4)])).toBeNull();
    expect(peakDay([cell(1, 12, 4)])).toBeNull();
    const flat = [1, 2, 3, 4, 5].flatMap((d) => [9, 10, 11, 12, 13, 14, 15, 16].map((h) => cell(d, h, 1)));
    expect(peakOf(flat)).toBeNull();
    expect(peakDay(flat)).toBeNull();
  });
});

describe('hours in English', () => {
  it.each([
    [['en-US'], '9 AM', '12 PM', '12 AM', '1pm'],
    [['en-GB', 'fr'], '9:00', '12:00', '24:00', '13:00'],
    // English on a French browser: its fields show 13:00, and so do we.
    [['fr-FR', 'fr'], '9:00', '12:00', '24:00', '13:00'],
    [['es-US'], '9 AM', '12 PM', '12 AM', '1pm'],
  ])('%o', (languages, morning, noon, midnight, narrow) => {
    browser(...languages);
    const spoken = (hour: number) => hourName(hour, 'en').replace('\u00a0', ' ');
    expect([spoken(9), spoken(12), spoken(24), hourName(13, 'en', true)]).toEqual([
      morning,
      noon,
      midnight,
      narrow,
    ]);
    const five = new Date(2026, 11, 26, 17, 32).toLocaleTimeString(localeOf('en'), {
      hour: 'numeric',
      minute: '2-digit',
    });
    expect(five.replace(/\s/, ' ')).toBe(morning === '9 AM' ? '5:32 PM' : '17:32');
    expect(hourName(13, 'fr')).toBe('13\u00a0h');
  });
});
