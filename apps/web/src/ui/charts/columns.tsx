'use client';
import { useLanguage } from '@/lib/i18n';
import { Chart, Key, Tip, type Tone, useMarks, useWidth } from './frame';

const FILLS: Record<Tone, string> = {
  ink: 'fill-ink',
  base: 'fill-chart-base',
  soft: 'fill-chart-soft',
  near: 'fill-chart-near',
  miss: 'fill-chart-miss',
};
/** 1, 2 or 5 times a power of ten: the scale has round numbers, and its middle is a whole one. */
function roundUp(max: number) {
  if (max <= 2) return 2;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((s) => s * power >= max)! * power;
  return step % 2 ? step + 1 : step;
}

/** Counts over time. With two series, the first one stands on the baseline, so days compare. */
export function Columns({
  title,
  note,
  heading,
  series,
  items,
  height = 176,
  reference,
  onOpen,
}: {
  title: string;
  note?: string;
  /** What `label` is, at the top of the table. */
  heading: string;
  series: { key: string; label: string; tone: Tone }[];
  /** `partial`: this period is not over. Its column is lighter. */
  items: { key: string; label: string; values: number[]; partial?: boolean }[];
  height?: number;
  /** A usual value to compare with, drawn over the last `span` columns. */
  reference?: { value: number; label: string; span: number };
  onOpen?: (key: string) => void;
}) {
  const { language } = useLanguage();
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, mark, group } = useMarks(items.length);
  const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const max = roundUp(Math.max(1, reference?.value ?? 0, ...items.map((i) => total(i.values))));
  const number = new Intl.NumberFormat(language);
  const [top, bottom, left] = [8, height - 24, 12 + 7 * number.format(max).length];
  const step = Math.max(0, width - left) / Math.max(1, items.length);
  const bar = Math.max(2, Math.min(20, Math.floor(step * 0.7)));
  const h = (v: number) => (v / max) * (bottom - top);
  const every = Math.max(1, Math.ceil(56 / Math.max(1, step)));
  const say = (item: (typeof items)[number]) =>
    series.map((s, i) => `${s.label}: ${number.format(item.values[i] ?? 0)}`).join(', ');
  const current = active === null ? null : items[active];
  return (
    <Chart
      title={title}
      note={note}
      data={{
        columns: [heading, ...series.map((s) => s.label)],
        rows: items.map((i) => [i.label, ...i.values.map((v) => number.format(v))]),
      }}
    >
      {series.length > 1 && (
        <p className="mb-2 flex flex-wrap gap-x-4 text-sm">
          {series.map((s) => (
            <Key key={s.key} tone={s.tone}>
              {s.label}
            </Key>
          ))}
        </p>
      )}
      <div
        ref={ref}
        className="relative"
        style={{ height }}
        role="group"
        aria-label={title}
        onKeyDown={group}
      >
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="absolute inset-0">
            {[max, max / 2, 0].map((v) => (
              <g key={v}>
                <path
                  d={`M${left} ${Math.round(bottom - h(v)) + 0.5}H${width}`}
                  className={v ? 'stroke-rule' : 'stroke-field'}
                />
                <text x={left - 8} y={bottom - h(v) + 4} textAnchor="end" className="num fill-soft text-xs">
                  {number.format(v)}
                </text>
              </g>
            ))}
            {active !== null && (
              <rect
                x={left + active * step}
                y={top}
                width={step}
                height={bottom - top}
                className="fill-sheet"
              />
            )}
            {items.map((item, i) => {
              let base = bottom;
              const middle = left + (i + 0.5) * step;
              return (
                <g key={item.key}>
                  {item.values.map((v, s) => {
                    if (!v) return null;
                    const size = Math.max(2, h(v));
                    base -= size;
                    const y = base;
                    base -= 2;
                    return (
                      <rect
                        key={series[s]!.key}
                        x={middle - bar / 2}
                        y={y}
                        width={bar}
                        height={size}
                        className={FILLS[item.partial ? 'soft' : series[s]!.tone]}
                      />
                    );
                  })}
                  {i % every === 0 && middle < width - 20 && (
                    <text x={middle} y={height - 6} textAnchor="middle" className="num fill-soft text-xs">
                      {item.label}
                    </text>
                  )}
                </g>
              );
            })}
            {reference && (
              <path
                d={`M${left + (items.length - Math.min(items.length, reference.span)) * step} ${Math.round(bottom - h(reference.value))}H${width}`}
                strokeWidth={2}
                className="stroke-ink"
              />
            )}
          </svg>
        )}
        {width > 0 &&
          items.map((item, i) => (
            <button
              key={item.key}
              type="button"
              {...mark(i)}
              onClick={() => onOpen?.(item.key)}
              aria-label={`${item.label}: ${say(item)}`}
              className={`focus-inset absolute [--focus-offset:-1px] ${onOpen ? '' : 'cursor-default'}`}
              style={{ left: left + i * step, width: step, top, height: bottom - top }}
            />
          ))}
        {current && active !== null && (
          <Tip x={left + (active + 0.5) * step} y={bottom - h(total(current.values)) - 2}>
            <b>{current.label}</b> {say(current)}
            {reference && `, ${reference.label}: ${number.format(reference.value)}`}
          </Tip>
        )}
      </div>
    </Chart>
  );
}
