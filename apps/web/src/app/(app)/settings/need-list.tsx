'use client';
import { Check, Minus } from 'lucide-react';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import type { Need } from './needs';

/** What is there and what is missing, with the page where it is done. */
export function NeedList({ needs }: { needs: Need[] }) {
  const t = useT();
  return (
    <ul>
      {needs.map(({ ok, text, href, link }) => (
        <li
          key={text}
          className="flex min-h-10 flex-wrap items-center gap-x-3 border-b border-rule py-1.5 sm:flex-nowrap"
        >
          {ok ? (
            <Check size={16} aria-hidden className="shrink-0 text-live" />
          ) : (
            <Minus size={16} aria-hidden className="shrink-0 text-soft" />
          )}
          <span className="min-w-0 flex-1">
            <span className="sr-only">{ok ? t('Done: ', 'Fait : ') : t('Missing: ', 'Manque : ')}</span>
            {text}
          </span>
          {!ok && (
            <Link
              href={href}
              className="link flex items-center max-lg:min-h-11 max-sm:basis-full max-sm:pl-7"
            >
              {link}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
