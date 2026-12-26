import { hourName, type Language, localeOf, type T } from '@/lib/i18n';

/** What is happening, in two short sentences: who waits, and who can answer. Closed, nobody rings: say until when. */
export function answer(waiting: number, available: number, t: T, closed?: string): string {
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
  // A call that arrived before closing time still rings.
  return [wait, (!closed || waiting > 0) && free, closed]
    .filter(Boolean)
    .join(' ')
    .replace(/(\d) /g, '$1\u00a0');
}

/** "Closed until Monday 9 AM.", on a clock of the organization. `opensAt` is null when no number ever opens. */
export function closedUntil(
  opensAt: string | null,
  timezone: string,
  t: T,
  language: Language,
  now = new Date(),
): string {
  if (!opensAt) return t('All numbers are closed.', 'Tous les numéros sont fermés.');
  const at = new Date(opensAt);
  const day = (date: Date) =>
    Date.parse(date.toLocaleDateString('sv-SE', { timeZone: timezone })) / 86_400_000;
  const away = day(at) - day(now);
  const [hour, minute] = at.toLocaleTimeString('sv-SE', { timeZone: timezone }).split(':').map(Number);
  const time = !minute
    ? hourName(hour!, language)
    : language === 'fr'
      ? `${hour}\u00a0h\u00a0${String(minute).padStart(2, '0')}`
      : at.toLocaleTimeString(localeOf(language), {
          timeZone: timezone,
          hour: 'numeric',
          minute: '2-digit',
        });
  const name =
    away === 0
      ? ''
      : away === 1
        ? t('tomorrow ', 'demain ')
        : `${at.toLocaleDateString(localeOf(language), { timeZone: timezone, weekday: 'long' })} `;
  return t(`Closed until ${name}${time}.`, `Fermé jusqu’à ${name}${time}.`);
}
