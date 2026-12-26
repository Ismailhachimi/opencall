'use client';
import { useT } from '@/lib/i18n';
import { Chart, Tip, useMarks, useWidth } from './frame';

export interface Point {
  /** Short, for the axis. */
  label: string;
  /** `null`: nothing to measure. The line stops. */
  value: number | null;
  /** The value in words, when `format` would say too much of it: "3 of 8", and not "38%". */
  text?: string;
  /** What the value is made of, such as "46 of 50 calls". */
  detail?: string;
}

/** One measure over time. The scale is given, not guessed, and the last point has its value beside it. */
export function Line({
  title,
  note,
  headings,
  points,
  min,
  max,
  format,
  onOpen,
}: {
  title: string;
  note?: string;
  /** Of the table: the label, the value and its detail. */
  headings: [string, string, string];
  points: Point[];
  min: number;
  max: number;
  format: (value: number) => string;
  onOpen?: (index: number) => void;
}) {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, mark, group } = useMarks(points.length);
  const HEIGHT = 156;
  const [top, bottom, left, right] = [10, HEIGHT - 26, 46, width - (points.at(-1)?.text ? 76 : 54)];
  const x = (i: number) => (points.length < 2 ? left : left + (i * (right - left)) / (points.length - 1));
  const y = (v: number) => bottom - ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * (bottom - top);
  const say = (p: Point) => (p.value === null ? '–' : (p.text ?? format(p.value)));
  const path = points
    .map((p, i) =>
      p.value === null ? '' : `${i && points[i - 1]!.value !== null ? 'L' : 'M'}${x(i)} ${y(p.value)}`,
    )
    .join('');
  const last = points.findLastIndex((p) => p.value !== null);
  const step = (right - left) / Math.max(1, points.length - 1);
  // As many dates as fit, always with the last one.
  const every = Math.max(1, Math.ceil(72 / Math.max(1, step)));
  const dated = (i: number) => (points.length - 1 - i) % every === 0;
  return (
    <Chart
      title={title}
      note={note}
      data={{
        columns: headings,
        rows: points.map((p) => [p.label, say(p), p.detail ?? '']),
      }}
    >
      <div
        ref={ref}
        className="relative"
        style={{ height: HEIGHT }}
        role="group"
        aria-label={title}
        onKeyDown={group}
      >
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={HEIGHT} className="absolute inset-0">
            {[max, (min + max) / 2, min].map((v) => (
              <g key={v}>
                <path d={`M${left} ${Math.round(y(v)) + 0.5}H${right}`} className="stroke-rule" />
                <text x={0} y={y(v) + 4} className="num fill-soft text-xs">
                  {format(v)}
                </text>
              </g>
            ))}
            {points.map(
              (p, i) =>
                dated(i) && (
                  <text
                    key={p.label}
                    x={x(i)}
                    y={HEIGHT - 6}
                    textAnchor={i === 0 ? 'start' : 'middle'}
                    className="num fill-soft text-xs"
                  >
                    {p.label}
                  </text>
                ),
            )}
            {active !== null && <path d={`M${x(active)} ${top}V${bottom}`} className="stroke-field" />}
            <path d={path} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-ink" />
            {[last, active].map((i, n) => {
              const value = i === null ? undefined : points[i]?.value;
              return value === null || value === undefined ? null : (
                <circle
                  key={n}
                  cx={x(i!)}
                  cy={y(value)}
                  r={4}
                  strokeWidth={2}
                  className="fill-ink stroke-paper"
                />
              );
            })}
            {last >= 0 && (
              <text
                x={x(last) + 9}
                y={y(points[last]!.value!) + 4}
                className="num fill-ink text-sm font-semibold"
              >
                {say(points[last]!)}
              </text>
            )}
          </svg>
        )}
        {width > 0 &&
          points.map((p, i) => (
            <button
              key={p.label}
              type="button"
              {...mark(i)}
              onClick={() => onOpen?.(i)}
              aria-label={`${p.label}: ${p.value === null ? t('no calls', 'aucun appel') : say(p)}${p.detail ? `, ${p.detail}` : ''}`}
              className={`focus-inset absolute ${onOpen ? '' : 'cursor-default'}`}
              style={{ left: x(i) - step / 2, width: step, top: 0, height: bottom }}
            />
          ))}
        {active !== null && points[active] && (
          <Tip x={x(active)} y={points[active].value === null ? top + 20 : y(points[active].value!)}>
            {points[active].label}:{' '}
            <b>{points[active].value === null ? t('no calls', 'aucun appel') : say(points[active])}</b>
            {points[active].detail && `, ${points[active].detail}`}
          </Tip>
        )}
      </div>
    </Chart>
  );
}
