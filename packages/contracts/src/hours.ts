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

const DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

/** What a clock on the wall shows at this moment, as if it were UTC: read it with getUTCHours and the like. */
export function wallClock(timezone: string, at: number): number {
  let format = formats.get(timezone);
  if (!format) {
    const digits = { year: 'numeric', month: 'numeric', day: 'numeric' } as const;
    const time = { hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' } as const;
    format = new Intl.DateTimeFormat('en-US', { timeZone: timezone, ...digits, ...time });
    formats.set(timezone, format);
  }
  const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second);
}
/** The moment a clock on the wall shows `local`. */
function moment(timezone: string, local: number): number {
  const guess = local - (wallClock(timezone, local) - local);
  return guess - (wallClock(timezone, guess) - local);
}

/** Every opening between two moments, in milliseconds. Right on the days when the clock changes. */
export function openRanges(
  hours: BusinessHours | null,
  timezone: string,
  from: Date,
  to: Date,
): [number, number][] {
  const [start, end] = [from.getTime(), to.getTime()];
  if (start >= end) return [];
  if (!hours) return [[start, end]];
  const ranges: [number, number][] = [];
  const minutes = (time: string) => (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 60_000;
  const last = wallClock(timezone, end);
  for (let day = Math.floor(wallClock(timezone, start) / DAY) * DAY; day <= last; day += DAY) {
    const weekday = String(new Date(day).getUTCDay() || 7) as keyof BusinessHours;
    for (const [open, close] of hours[weekday] ?? []) {
      const a = Math.max(start, moment(timezone, day + minutes(open)));
      const b = Math.min(end, moment(timezone, day + minutes(close)));
      if (a < b) ranges.push([a, b]);
    }
  }
  return ranges;
}

/** When a closed number opens again. Null: it is open, or it never opens. */
export function nextOpening(
  hours: BusinessHours | null,
  timezone: string,
  at: Date = new Date(),
): Date | null {
  if (isOpen(hours, timezone, at)) return null;
  const [first] = openRanges(hours, timezone, at, new Date(at.getTime() + 8 * DAY)).sort(
    (a, b) => a[0] - b[0],
  );
  return first ? new Date(first[0]) : null;
}
