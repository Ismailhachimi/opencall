import type { T } from '@/lib/i18n';

/** What is happening, in two short sentences: who waits, and who can answer. */
export function answer(waiting: number, available: number, t: T): string {
  const wait =
    waiting === 0
      ? t('Nobody is waiting.', 'Personne n’attend.')
      : waiting === 1
        ? t('1 call is waiting.', '1 appel attend.')
        : t(`${waiting} calls are waiting.`, `${waiting} appels attendent.`);
  const free =
    available === 0
      ? t('Nobody is free to answer.', 'Personne n’est disponible pour répondre.')
      : available === 1
        ? t('1 person can answer.', '1 personne peut répondre.')
        : t(`${available} people can answer.`, `${available} personnes peuvent répondre.`);
  return `${wait} ${free}`.replace(/(\d) /g, '$1\u00a0');
}
