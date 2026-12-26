'use client';
import { useT } from '@/lib/i18n';
import { Chart, Tip, useMarks, useWidth } from './frame';

export interface Bar {
  key: string;
  label: string;
  value: number;
  /** The same thing the week before: a mark across the bar. */
  previous?: number;
  /** The one the title talks about. */
  strong?: boolean;
}

/** Amounts to compare, longest first. The numbers are in one column on the right. */
export function Bars({
  title,
  note,
  headings,
  bars,
  previousLabel,
  onOpen,
}: {
  title: string;
  note?: string;
  /** Of the table: what a bar is, and what it counts. */
  headings: [string, string];
  bars: Bar[];
  /** What `previous` is, such as "the week before". */
  previousLabel?: string;
  onOpen?: (key: string) => void;
}) {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, mark, group } = useMarks(bars.length);
  const max = Math.max(1, ...bars.flatMap((b) => [b.value, b.previous ?? 0]));
  const narrow = width < 440;
  const LABEL = narrow ? 0 : 152;
  const room = Math.max(0, width - LABEL - 48);
  const ROW = narrow ? 44 : 32;
  const current = active === null ? null : bars[active];
  return (
    <Chart
      title={title}
      note={note ?? (previousLabel ? t(`mark: ${previousLabel}`, `trait : ${previousLabel}`) : undefined)}
      data={{
        columns: [...headings, ...(previousLabel ? [previousLabel] : [])],
        rows: bars.map((b) => [b.label, b.value, ...(previousLabel ? [b.previous ?? '–'] : [])]),
      }}
    >
      <div ref={ref} className="relative" role="group" aria-label={title} onKeyDown={group}>
        {bars.map((b, i) => (
          <button
            key={b.key}
            type="button"
            {...mark(i)}
            onClick={() => onOpen?.(b.key)}
            aria-label={`${b.label}: ${b.value}${b.previous === undefined ? '' : `, ${previousLabel}: ${b.previous}`}`}
            style={{ height: ROW, paddingTop: narrow ? 20 : 0 }}
            className={`focus-inset relative flex w-full items-center text-left hover:bg-sheet ${onOpen ? '' : 'cursor-default'}`}
          >
            <span
              style={{ width: narrow ? '100%' : LABEL - 12 }}
              className={`truncate ${narrow ? 'absolute left-0 top-0' : ''}`}
            >
              {b.label}
            </span>
            <span
              className={`absolute h-4.5 ${b.strong ? 'bg-ink' : 'bg-chart-base'}`}
              style={{ left: LABEL, width: (b.value / max) * room }}
            />
            {b.previous !== undefined && (
              <span
                className="absolute h-6 w-1.5 border-x-2 border-paper bg-ink"
                style={{ left: LABEL + (b.previous / max) * room - 3 }}
              />
            )}
            <span className="num ml-auto font-semibold">{b.value}</span>
          </button>
        ))}
        {current && active !== null && (
          <Tip x={LABEL + ((current.value / max) * room) / 2} y={active * ROW + (narrow ? 20 : 4)}>
            {current.label}: <b>{current.value}</b>
            {current.previous !== undefined && `, ${previousLabel}: ${current.previous}`}
          </Tip>
        )}
      </div>
    </Chart>
  );
}
