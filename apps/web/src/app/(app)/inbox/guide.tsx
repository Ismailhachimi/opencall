'use client';
import Link from 'next/link';
import { useState } from 'react';
import { pointsOf } from '@/lib/guide';
import { useT } from '@/lib/i18n';
import { useGuide } from '@/lib/queries';
import { SectionTitle } from '@/ui/kit';

/**
 * The page chosen for this number: what to say, and the points to cover. A page without any keeps its link. Ticks help
 * this person and go nowhere.
 */
export function Guide({ path, callId }: { path: string; callId: string }) {
  const t = useT();
  const { data: page } = useGuide(path);
  const key = `opencall:points:${callId}`;
  const [done, setDone] = useState<string[]>(() => JSON.parse(sessionStorage.getItem(key) ?? '[]'));
  if (!page) return null;
  const points = pointsOf(page.body);
  const toggle = (point: string) => {
    const next = done.includes(point) ? done.filter((p) => p !== point) : [...done, point];
    setDone(next);
    sessionStorage.setItem(key, JSON.stringify(next));
  };
  return (
    <section>
      <SectionTitle
        level="h3"
        note={
          <Link
            href={`/knowledge?page=${page.id}`}
            className="link inline-flex items-center text-ink max-lg:h-11"
          >
            {t('Open the page', 'Ouvrir la page')}
          </Link>
        }
      >
        {points.length > 0 && t('To cover ', 'À couvrir ')}
        <span className={points.length > 0 ? 'font-normal text-soft' : ''}>{page.title}</span>
      </SectionTitle>
      {page.say && <p className="mt-2 text-md">{page.say}</p>}
      <ul className="mt-1.5 empty:hidden">
        {points.map((point) => (
          <li key={point}>
            <label className="flex min-h-7 items-center gap-2.5 max-lg:min-h-11">
              <input
                type="checkbox"
                className="size-4 shrink-0"
                checked={done.includes(point)}
                onChange={() => toggle(point)}
              />
              <span className={done.includes(point) ? 'text-soft' : ''}>{point}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
