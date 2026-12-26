'use client';
import { useMemo, useState } from 'react';
import { difference, type Line } from '@/lib/diff';
import { useT } from '@/lib/i18n';

const AROUND = 2;

/** What changed, readable without colour: added words are underlined, removed ones are struck out. */
export function Difference({ before, after }: { before: string; after: string }) {
  const t = useT();
  const lines = useMemo(() => difference(before, after), [before, after]);
  const [whole, setWhole] = useState(false);
  const near = (i: number) =>
    lines.slice(Math.max(0, i - AROUND), i + AROUND + 1).some((line) => line.change !== 'same');
  const groups: { hidden: boolean; lines: Line[] }[] = [];
  lines.forEach((line, i) => {
    const hidden = !whole && !near(i);
    if (groups.at(-1)?.hidden === hidden) groups.at(-1)!.lines.push(line);
    else groups.push({ hidden, lines: [line] });
  });
  return (
    <div className="break-words text-md">
      {groups.map((group, i) =>
        group.hidden && group.lines.length > 1 ? (
          <button
            key={i}
            type="button"
            onClick={() => setWhole(true)}
            className="link my-1 block text-sm text-soft max-lg:min-h-11"
          >
            {t(`${group.lines.length} lines without change`, `${group.lines.length} lignes sans changement`)}
          </button>
        ) : (
          group.lines.map((line, j) => <OneLine key={`${i}-${j}`} line={line} />)
        ),
      )}
    </div>
  );
}

const OneLine = ({ line }: { line: Line }) => (
  <p className={`min-h-5.5 whitespace-pre-wrap ${line.change === 'same' ? 'text-soft' : ''}`}>
    {line.parts.map((part, i) =>
      part.change === 'added' ? (
        <ins key={i} className="bg-select decoration-1 underline-offset-3">
          {part.text}
        </ins>
      ) : part.change === 'removed' ? (
        <del key={i} className="text-soft">
          {part.text}
        </del>
      ) : (
        part.text
      ),
    )}
  </p>
);

export function DifferenceKey() {
  const t = useT();
  return (
    <span className="text-sm text-soft">
      <ins className="bg-select text-ink underline-offset-3">{t('added', 'ajouté')}</ins>{' '}
      <del>{t('removed', 'supprimé')}</del>
    </span>
  );
}
