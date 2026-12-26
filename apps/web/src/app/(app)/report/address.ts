import type { CallSet } from '@opencall/contracts';
import { CALL_SETS } from '@opencall/contracts';
import { useRouter, useSearchParams } from 'next/navigation';

/** The list of calls behind one figure. Without a week, the one of the page. */
export interface Opening {
  set: CallSet;
  week?: string;
  weekday?: number;
  hour?: number;
  weeks?: number;
  topicId?: string;
  memberId?: string;
}
const KEYS = ['weekday', 'hour', 'weeks', 'topicId', 'memberId'] as const;

/** What the page shows is written in its address: it can be sent, kept, and found again after reading a call. */
export function useReportAddress() {
  const router = useRouter();
  const params = useSearchParams();
  const read = (key: string) => params.get(key) ?? undefined;
  const page = { week: read('week'), teamId: read('teamId'), numberId: read('numberId') };
  const set = CALL_SETS.find((s) => s === read('list'));
  const opening: Opening | null = set
    ? {
        set,
        week: read('listWeek'),
        ...Object.fromEntries(
          KEYS.flatMap((key) => {
            const value = read(key);
            return value === undefined ? [] : [[key, key.endsWith('Id') ? value : Number(value)]];
          }),
        ),
      }
    : null;
  const address = (next: Record<string, string | number | undefined>) => `/report${queryOf(next)}`;
  return {
    ...page,
    opening,
    change: (next: Partial<typeof page>) => router.push(address({ ...page, ...next }), { scroll: false }),
    open: (o: Opening | null) => {
      const { set: list, week: listWeek, ...rest } = o ?? {};
      router.replace(address({ ...page, list, listWeek, ...rest }), { scroll: false });
    },
  };
}

export function queryOf(values: object): string {
  const given = Object.entries(values).filter(([, v]) => v !== undefined && v !== '');
  return given.length ? `?${new URLSearchParams(given.map(([k, v]) => [k, String(v)]))}` : '';
}
