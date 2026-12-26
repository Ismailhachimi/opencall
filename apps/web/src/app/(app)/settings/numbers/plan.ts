import type { PlanView } from '@opencall/contracts';
import type { Language, T } from '@/lib/i18n';

export const listOf = (names: string[], language: Language) =>
  new Intl.ListFormat(language, { type: 'conjunction' }).format(names);

/** What the server includes, and what is used. `places`: the names of its countries. */
export function planSentence(plan: PlanView, places: string[], t: T, language: Language): string {
  // French counts 0 and 1 as one, English only 1.
  const count = (n: number, en: string, fr: string) =>
    `${n} ${t(n === 1 ? en : `${en}s`, n < 2 ? fr : `${fr}s`)}`;
  const numbers = (n: number) => count(n, 'number', 'numéro');
  const minutes = (n: number) => count(n, 'minute', 'minute');
  const { numbers: n, minutes: m } = plan;
  const where = listOf(places, language);
  return t(
    `Your plan includes ${numbers(n.included)} and ${minutes(m.included)} of outgoing calls a month, for ${where} only. Used so far: ${numbers(n.used)}, ${minutes(m.used)}.`,
    `Votre offre comprend ${numbers(n.included)} et ${minutes(m.included)} d’appels sortants par mois, uniquement pour ce pays : ${where}. Déjà utilisé : ${numbers(n.used)}, ${minutes(m.used)}.`.replace(
      'ce pays',
      places.length > 1 ? 'ces pays' : 'ce pays',
    ),
  );
}
