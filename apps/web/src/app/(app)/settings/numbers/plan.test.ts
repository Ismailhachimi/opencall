import type { PlanView } from '@opencall/contracts';
import { expect, it } from 'vitest';
import type { T } from '@/lib/i18n';
import { planSentence } from './plan';

const plan = (used: number, minutes: number): PlanView => ({
  numbers: { used, included: 1 },
  minutes: { used: minutes, included: 100 },
  countries: ['FR'],
});
const en: T = (text) => text;
const fr: T = (_, text) => text;

it('counts in words that people use', () => {
  expect(planSentence(plan(0, 1), ['France'], en, 'en')).toBe(
    'Your plan includes 1 number and 100 minutes of outgoing calls a month, for France only. Used so far: 0 numbers, 1 minute.',
  );
  expect(planSentence(plan(0, 1), ['France'], fr, 'fr')).toBe(
    'Votre offre comprend 1 numéro et 100 minutes d’appels sortants par mois, uniquement pour ce pays : France. Déjà utilisé : 0 numéro, 1 minute.',
  );
  expect(planSentence(plan(2, 6), ['France', 'Belgique'], fr, 'fr')).toContain(
    'pour ces pays : France et Belgique. Déjà utilisé : 2 numéros, 6 minutes.',
  );
});
