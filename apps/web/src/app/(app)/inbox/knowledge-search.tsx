'use client';
import type { KbSearchHit } from '@opencall/contracts';
import Link from 'next/link';
import { useDeferredValue, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useKnowledge, useKnowledgeSearch } from '@/lib/queries';
import { useShortcut } from '@/phone/shortcuts';
import { SearchField, SectionTitle } from '@/ui/kit';

/** The answer while the customer is on the line. Absent when there is no page to search. */
export function KnowledgeSearch() {
  const t = useT();
  const { data: pages } = useKnowledge();
  const [text, setText] = useState('');
  const search = useDeferredValue(text.trim());
  const { data: hits } = useKnowledgeSearch(search);
  const field = useRef<HTMLInputElement>(null);
  const some = !!pages?.length;
  useShortcut('S', () => field.current?.focus(), some);
  if (!some) return null;
  return (
    <section>
      <SectionTitle level="h3">{t('Knowledge', 'Savoir')}</SectionTitle>
      <SearchField
        ref={field}
        value={text}
        onChange={setText}
        aria-keyshortcuts="S"
        label={t('Search the pages', 'Chercher dans les pages')}
        className="mt-2"
      />
      <ul aria-live="polite">
        {search.length > 1 && hits?.slice(0, 5).map((hit) => <Hit key={hit.id} hit={hit} />)}
        {search.length > 1 && hits?.length === 0 && (
          <li className="py-2 text-soft">{t('No page says this.', 'Aucune page n’en parle.')}</li>
        )}
      </ul>
    </section>
  );
}

function Hit({ hit }: { hit: KbSearchHit }) {
  const t = useT();
  return (
    <li className="border-b border-rule py-2.5 last:border-0">
      <p className="flex items-baseline justify-between gap-4">
        <span className="font-semibold">{hit.title}</span>
        <Link
          href={`/knowledge?page=${hit.id}`}
          className="link inline-flex items-center text-sm max-lg:h-11"
        >
          {t('Open', 'Ouvrir')}
        </Link>
      </p>
      {hit.internal && (
        <p className="text-sm text-wait">
          {t('For us only: do not read it out.', 'Pour nous seulement : à ne pas lire au client.')}
        </p>
      )}
      {hit.say && <p>{hit.say}</p>}
      <p className={hit.say ? 'text-soft' : ''}>
        {marked(hit.excerpt).map(([words, found], i) =>
          found ? (
            <mark key={i} className="bg-transparent font-semibold text-ink">
              {words}
            </mark>
          ) : (
            words
          ),
        )}
      </p>
    </li>
  );
}
/** The words found are between \u0001 and \u0002. */
const marked = (excerpt: string) =>
  excerpt
    .split('\u0001')
    .flatMap((part, i): [string, boolean][] => {
      if (i === 0) return [[part, false]];
      const [found = '', rest = ''] = part.split('\u0002');
      return [
        [found, true],
        [rest, false],
      ];
    })
    .filter(([words]) => words);
