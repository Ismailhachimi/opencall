'use client';
import { type KeyboardEvent, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useT } from '@/lib/i18n';
import { SectionTitle, Table } from '../kit';

const drawings = new Set<() => void>();
/** Draws every chart at its present width, at once: before it prints, a browser does not wait for the observers. */
export const measureCharts = () =>
  flushSync(() => {
    for (const measure of drawings) measure();
  });

/** Width of the element that holds the drawing. A chart is drawn at its real size: text never shrinks. */
export function useWidth<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.floor(element.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(element);
    drawings.add(measure);
    return () => {
      observer.disconnect();
      drawings.delete(measure);
    };
  }, []);
  return [ref, width] as const;
}

/**
 * One tab stop for all the marks of a chart, then the arrows. The same mark is active under the mouse and under
 * the keyboard, so both show the same values.
 */
export function useMarks(count: number, columns = count) {
  const [active, setActive] = useState<number | null>(null);
  const [stop, setStop] = useState(0);
  const group = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const marks = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-mark]')];
      const at = marks.indexOf(document.activeElement as HTMLElement);
      const to = {
        ArrowRight: at + 1,
        ArrowLeft: at - 1,
        ArrowDown: at + (columns < count ? columns : 1),
        ArrowUp: at - (columns < count ? columns : 1),
        Home: 0,
        End: marks.length - 1,
        Escape: at,
      }[e.key];
      if (to === undefined || at < 0) return;
      if (e.key === 'Escape') return setActive(null);
      e.preventDefault();
      marks[to]?.focus();
    },
    [count, columns],
  );
  const mark = (index: number) => ({
    'data-mark': index,
    tabIndex: index === Math.min(stop, count - 1) ? 0 : -1,
    onPointerEnter: () => setActive(index),
    onPointerLeave: () => setActive(null),
    onFocus: () => {
      setStop(index);
      setActive(index);
    },
    onBlur: () => setActive(null),
  });
  return { active, mark, group };
}

/** The values of one mark. `x` is the middle and `y` the top of the mark, inside a `relative` parent. */
export function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const room = tip.parentElement!.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(x - tip.offsetWidth / 2, room))}px`;
    tip.style.top = `${y - tip.offsetHeight - 6}px`;
  });
  return (
    <div
      ref={ref}
      aria-hidden
      className="num pointer-events-none absolute z-20 w-max max-w-64 rounded-md bg-ink px-2 py-1 text-sm text-paper"
    >
      {children}
    </div>
  );
}

export interface ChartData {
  columns: string[];
  rows: (string | number)[][];
}
/** The values of a chart, as a table. The first column names the row. */
const capital = <V,>(value: V) =>
  typeof value === 'string' ? value.charAt(0).toUpperCase() + value.slice(1) : value;
export const ChartTable = ({ caption, columns, rows }: ChartData & { caption: string }) => (
  <Table<(string | number)[]>
    caption={caption}
    rows={rows}
    rowKey={(row, i) => `${row[0]}-${i}`}
    columns={columns.map((label, i) => ({
      key: String(i),
      label: capital(label),
      figure: i > 0,
      cell: (row) => (i ? row[i] : capital(row[i])),
    }))}
  />
);

/** Title, note, and the button that swaps the drawing for its table. The title is the question, or the finding. */
export function Chart({
  title,
  note,
  data,
  children,
}: {
  title: string;
  note?: ReactNode;
  data?: ChartData;
  children: ReactNode;
}) {
  const t = useT();
  const [table, setTable] = useState(false);
  return (
    <section className="min-w-0">
      <SectionTitle
        note={
          (note || data) && (
            <span className="flex items-baseline gap-4">
              {note}
              {data && (
                <button
                  type="button"
                  aria-pressed={table}
                  onClick={() => setTable(!table)}
                  className="link text-base text-ink print:hidden"
                >
                  {table ? t('Chart', 'Graphique') : t('Table', 'Tableau')}
                </button>
              )}
            </span>
          )
        }
      >
        {title}
      </SectionTitle>
      <div className="pt-3">{table && data ? <ChartTable caption={title} {...data} /> : children}</div>
    </section>
  );
}

/** A square of the colour of the marks, beside the words that name them. */
export const Key = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className="flex items-baseline gap-1.5">
    <span aria-hidden className={`size-2.5 shrink-0 ${TONES[tone]}`} />
    <span>{children}</span>
  </span>
);
/** `near`: not lost yet, but on the way to `miss`. */
export type Tone = 'ink' | 'base' | 'soft' | 'near' | 'miss';
export const TONES: Record<Tone, string> = {
  ink: 'bg-ink',
  base: 'bg-chart-base',
  soft: 'bg-chart-soft',
  near: 'bg-chart-near',
  miss: 'bg-chart-miss',
};
