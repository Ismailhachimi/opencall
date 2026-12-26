'use client';
import { shareOf } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Chart, Key, Tip, TONES, type Tone, useMarks, useWidth } from './frame';

export interface Segment {
  key: string;
  label: string;
  value: number;
  /** `soft` for the ordinary parts, `miss` for the one that needs somebody. */
  tone: Tone;
}

/** The parts of a whole, on one bar. Every part prints its number. */
export function Segments({
  title,
  note,
  headings,
  parts,
  onOpen,
}: {
  title: string;
  note?: string;
  /** Of the table: what a part is, and what is counted. */
  headings: [string, string];
  parts: Segment[];
  /** Opens the calls behind a part. */
  onOpen?: (key: string) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [ref, width] = useWidth<HTMLDivElement>();
  const shown = parts.filter((p) => p.value > 0);
  const { active, mark, group } = useMarks(shown.length);
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const share = (value: number) => shareOf(value, total, t, language);
  // Every part keeps enough room for its number.
  const MIN = 30;
  const spare = Math.max(0, width - 2 * (shown.length - 1) - MIN * shown.length);
  const size = (value: number) => MIN + (spare * value) / (total || 1);
  const middle = (index: number) =>
    shown.slice(0, index).reduce((x, p) => x + size(p.value) + 2, 0) + size(shown[index]!.value) / 2;
  return (
    <Chart
      title={title}
      note={note}
      data={{
        columns: [...headings, t('Share', 'Part')],
        rows: parts.map((p) => [p.label, p.value, total ? share(p.value) : '–']),
      }}
    >
      <div ref={ref} className="relative" onKeyDown={group} role="group" aria-label={title}>
        <div className="flex h-7 gap-0.5 bg-paper">
          {total === 0 && <span className="w-full bg-sheet" />}
          {width > 0 &&
            shown.map((p, i) => (
              <button
                key={p.key}
                type="button"
                {...mark(i)}
                onClick={() => onOpen?.(p.key)}
                aria-label={`${p.label}: ${p.value}, ${share(p.value)}`}
                style={{ width: size(p.value) }}
                className={`num focus-inset shrink-0 px-2 text-left font-semibold ${TONES[p.tone]} ${
                  p.tone === 'miss'
                    ? 'text-on-miss [--focus:var(--on-miss)]'
                    : p.tone === 'soft' || p.tone === 'near'
                      ? 'text-ink'
                      : p.tone === 'base'
                        ? 'text-on-signal [--focus:var(--on-signal)]'
                        : 'text-paper [--focus:var(--paper)]'
                } ${onOpen ? '' : 'cursor-default'}`}
              >
                {p.value}
              </button>
            ))}
        </div>
        {active !== null && shown[active] && (
          <Tip x={middle(active)} y={0}>
            {shown[active].label}: <b>{shown[active].value}</b> ({share(shown[active].value)})
          </Tip>
        )}
      </div>
      <ul className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-4 gap-y-1">
        {parts.map((p) => (
          <li key={p.key} className={p.tone === 'miss' && p.value ? 'font-semibold' : ''}>
            <Key tone={p.tone}>
              {onOpen && p.value ? (
                // The part of the bar is the control: these words are a larger target for the mouse.
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => onOpen(p.key)}
                  className="text-left hover:underline"
                >
                  <span className="num">{p.value}</span> {p.label}
                </button>
              ) : (
                <>
                  <span className="num">{p.value}</span> {p.label}
                </>
              )}
            </Key>
          </li>
        ))}
      </ul>
    </Chart>
  );
}
