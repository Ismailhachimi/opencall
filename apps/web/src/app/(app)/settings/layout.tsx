'use client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Empty } from '@/ui/kit';
import { useSections } from './sections';

/** The list of settings on the left, one of them on the right. On a small screen, one or the other. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const t = useT();
  const path = usePathname();
  const { mine, all } = useSections();
  const index = path === '/settings';
  const allowed = index ? mine.length > 0 : mine.some((s) => path.startsWith(s.href));
  return (
    <div className="grid h-full lg:grid-cols-[13.5rem_minmax(0,1fr)]">
      <nav
        aria-label={t('Settings', 'Réglages')}
        className="focus-inset min-h-0 overflow-y-auto border-r border-rule bg-sheet max-lg:hidden"
      >
        <p className="flex h-14 items-center px-4 text-md font-semibold">{t('Settings', 'Réglages')}</p>
        <ul className="border-t border-rule">
          {mine.map(({ href, label }) => {
            const current = path.startsWith(href);
            return (
              <li key={href} className="border-b border-rule">
                <Link
                  href={href}
                  aria-current={current ? 'page' : undefined}
                  className={`flex min-h-11 items-center px-4 py-2 ${current ? 'bg-select font-semibold' : 'hover:bg-well'}`}
                >
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div data-scroll className="scroll-pt-16 max-lg:scroll-pt-28 min-h-0 min-w-0 overflow-y-auto">
        {!index && mine.length > 0 && (
          <Link
            href="/settings"
            className="flex h-11 items-center gap-2 border-b border-rule bg-sheet px-4 font-semibold lg:hidden"
          >
            <ArrowLeft size={16} /> {t('Settings', 'Réglages')}
          </Link>
        )}
        {allowed ? (
          children
        ) : (
          <Empty title={t('Admins only', 'Réservé aux admins')}>
            {all.some((s) => path.startsWith(s.href)) || index
              ? t(
                  'Ask an admin of your organization to change these settings.',
                  'Demandez à un admin de votre organisation de changer ces réglages.',
                )
              : null}
          </Empty>
        )}
      </div>
    </div>
  );
}
