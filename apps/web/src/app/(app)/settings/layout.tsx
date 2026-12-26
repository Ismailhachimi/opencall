'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Empty, tab } from '@/ui/kit';

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const t = useT();
  const path = usePathname();
  const admin = useCan('admin');
  const tabs = [
    ['/settings/numbers', t('Numbers', 'Numéros')],
    ['/settings/team', t('Team', 'Équipe')],
    ['/settings/integrations', t('Integrations', 'Intégrations')],
    ['/settings/organization', t('Organization', 'Organisation')],
  ] as const;
  return (
    <>
      <header className="border-b border-rule bg-paper px-6 pt-4 max-lg:px-4">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl">{t('Settings', 'Réglages')}</h1>
        </div>
        <nav
          className="focus-inset -mx-2 mt-1 flex overflow-x-auto [scrollbar-width:none]"
          aria-label={t('Settings', 'Réglages')}
        >
          {tabs.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={path.startsWith(href) ? 'page' : undefined}
              className={tab(path.startsWith(href))}
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>
      {!admin ? (
        <Empty title={t('Admins only', 'Réservé aux admins')}>
          {t(
            'Ask an admin of your organization to change settings.',
            'Demandez à un admin de votre organisation de changer les réglages.',
          )}
        </Empty>
      ) : (
        <div className="max-w-4xl px-6 py-6 max-lg:px-4">{children}</div>
      )}
    </>
  );
}
