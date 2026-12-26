'use client';
import { type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Chart, type ChartData, Tip, useMarks, useWidth } from './frame';

/** Red says that somebody was lost. */
const MISSED = [
  'bg-heat-0 text-ink',
  'bg-heat-1 text-ink',
  'bg-heat-2 text-ink',
  'bg-heat-3 text-white [--focus:var(--white)]',
  'bg-heat-4 font-semibold text-white [--focus:var(--white)] dark:text-on-signal dark:[--focus:var(--on-signal)]',
];
/** For counts that are neither good nor bad. */
const COUNTS = [
  'bg-sheet text-ink',
  'bg-well text-ink',
  'bg-select text-ink',
  'bg-chart-soft text-ink',
  'bg-ink font-semibold text-paper [--focus:var(--paper)]',
];
/** 0, 1 to 2, 3 to 7, 8 to 12, 13 and more. */
export const heatStep = (n: number) => (n <= 0 ? 0 : n < 3 ? 1 : n < 8 ? 2 : n < 13 ? 3 : 4);

const sum = (values: (number | null)[]) => values.reduce<number>((total, n) => total + (n ?? 0), 0);

/** When it happens: a table whose cells also have a colour. It needs no other table. */
export function Heat({
  title,
  note,
  columns,
  rows,
  describe,
  missed,
  data,
  onOpen,
  onOpenRow,
}: {
  title: string;
  note?: string;
  columns: string[];
  /** `null`: closed at that time. */
  rows: { label: string; short?: string; values: (number | null)[] }[];
  /** The numbers are missed calls. */
  missed?: boolean;
  /** The values of a cell, in words. */
  describe: (row: number, column: number) => ReactNode;
  /** More than the drawing says, such as the calls that the missed ones are taken from. */
  data?: ChartData;
  onOpen?: (row: number, column: number) => void;
  /** Opens what the total of a row counts. */
  onOpenRow?: (row: number) => void;
}) {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, mark, group } = useMarks(rows.length * columns.length, columns.length);
  const max = Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v ?? 0)));
  const look = (n: number) => (missed ? MISSED[heatStep(n)] : COUNTS[Math.ceil((n / max) * 4)]);
  const HEAD = width < 440 ? 40 : 72;
  const TOTAL = 36;
  const cell = Math.max(20, (width - HEAD - TOTAL) / columns.length);
  const row = active === null ? 0 : Math.floor(active / columns.length);
  const column = active === null ? 0 : active % columns.length;
  return (
    <Chart title={title} note={note} data={data}>
      <div ref={ref} className="overflow-x-auto pt-px">
        <div className="relative" style={{ width: HEAD + TOTAL + cell * columns.length }}>
          <table className="w-full table-fixed border-separate border-spacing-0 text-sm" onKeyDown={group}>
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <td style={{ width: HEAD }} />
                {columns.map((c) => (
                  <th key={c} scope="col" className="num h-7 text-xs font-normal text-soft">
                    {c}
                  </th>
                ))}
                <th scope="col" style={{ width: TOTAL }} className="text-xs font-normal text-soft">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, y) => (
                <tr key={r.label}>
                  <th
                    scope="row"
                    className="h-7 truncate pr-2 text-left font-normal text-soft first-letter:uppercase"
                  >
                    {width < 440 && r.short ? (
                      <abbr title={r.label} className="no-underline">
                        {r.short}
                      </abbr>
                    ) : (
                      r.label
                    )}
                  </th>
                  {r.values.map((n, x) => (
                    <td key={columns[x]} className="h-7 p-0 pb-px pr-px">
                      <button
                        type="button"
                        {...mark(y * columns.length + x)}
                        onClick={() => onOpen?.(y, x)}
                        aria-label={`${r.label}, ${columns[x]}: ${n ?? t('closed', 'fermé')}`}
                        className={`num focus-inset block h-6.75 w-full [--focus-offset:-3px] ${
                          n === null ? 'bg-paper' : look(n)
                        } ${onOpen && n ? '' : 'cursor-default'}`}
                      >
                        {n || ''}
                      </button>
                    </td>
                  ))}
                  <td className="num p-0 text-center font-semibold">
                    {onOpenRow ? (
                      <button
                        type="button"
                        onClick={() => onOpenRow(y)}
                        aria-label={`${r.label}, total: ${sum(r.values)}`}
                        className="focus-inset h-7 w-full hover:bg-well"
                      >
                        {sum(r.values)}
                      </button>
                    ) : (
                      sum(r.values)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {active !== null && rows[row] && (
            <Tip x={HEAD + cell * (column + 0.5)} y={28 * (row + 1) + 5}>
              {describe(row, column)}
            </Tip>
          )}
        </div>
      </div>
    </Chart>
  );
}
