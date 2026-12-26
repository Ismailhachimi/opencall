/** Opening hours: ISO weekday (1 = Monday) -> list of ["09:00", "18:00"] ranges, in the number's timezone. */
export type BusinessHours = Partial<Record<'1' | '2' | '3' | '4' | '5' | '6' | '7', [string, string][]>>;

const WEEKDAYS: Record<string, keyof BusinessHours> = {
  Mon: '1',
  Tue: '2',
  Wed: '3',
  Thu: '4',
  Fri: '5',
  Sat: '6',
  Sun: '7',
};

/** `null` hours means always open. The end of a range is exclusive; "24:00" means end of day. */
export function isOpen(hours: BusinessHours | null, timezone: string, at: Date = new Date()): boolean {
  if (!hours) return true;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const now = `${get('hour')}:${get('minute')}`;
  const day = WEEKDAYS[get('weekday')];
  return !!day && (hours[day] ?? []).some(([from, to]) => now >= from && now < to);
}
