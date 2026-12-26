import { type Language, localeOf } from './i18n';

/** ISO weeks, Monday to Sunday, such as 2026-W51. Days are texts such as 2026-12-14: they have no time zone. */
const DAY = 86_400_000;
const text = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The Monday of the week that holds 4 January opens the year. */
function firstMonday(year: number): number {
  const fourth = Date.UTC(year, 0, 4);
  return fourth - ((new Date(fourth).getUTCDay() || 7) - 1) * DAY;
}
export function mondayOf(week: string): string {
  const [year, number] = week.split('-W').map(Number) as [number, number];
  return text(firstMonday(year) + (number - 1) * 7 * DAY);
}
export function weekOf(day: string): string {
  const time = Date.parse(day);
  const thursday = time + (4 - (new Date(time).getUTCDay() || 7)) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  return `${year}-W${String(Math.floor((thursday - firstMonday(year)) / (7 * DAY)) + 1).padStart(2, '0')}`;
}
export const shiftWeek = (week: string, by: number) =>
  weekOf(text(Date.parse(mondayOf(week)) + by * 7 * DAY));
/** The week that is running on a calendar of this time zone. */
export const presentWeek = (timezone: string, now = new Date()) =>
  weekOf(now.toLocaleDateString('sv-SE', { timeZone: timezone }));

/** "14 déc." for an axis. */
export const mondayLabel = (week: string, language: Language) =>
  new Date(mondayOf(week)).toLocaleDateString(localeOf(language), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** "14 au 20 décembre 2026", "28 décembre au 3 janvier 2027". */
export function weekName(week: string, language: Language): string {
  const monday = new Date(mondayOf(week));
  const sunday = new Date(monday.getTime() + 6 * DAY);
  const style = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' } as const;
  if (language === 'en') return new Intl.DateTimeFormat(localeOf('en'), style).formatRange(monday, sunday);
  const month = monday.getUTCMonth() === sunday.getUTCMonth() ? undefined : 'long';
  const first = monday.toLocaleDateString(localeOf(language), { day: 'numeric', month, timeZone: 'UTC' });
  return `${first} au ${sunday.toLocaleDateString(localeOf(language), style)}`
    .replace(/^1(?=\s)/, '1er')
    .replace(/ 1(?=\s)/, ' 1er');
}
/** 1 is Monday. */
export const weekdayName = (weekday: number, language: Language, style: 'long' | 'short' = 'long') =>
  // 5 January 2026 is a Monday.
  new Date(Date.UTC(2026, 0, 4 + weekday)).toLocaleDateString(localeOf(language), {
    weekday: style,
    timeZone: 'UTC',
  });
