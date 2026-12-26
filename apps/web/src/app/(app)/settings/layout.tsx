'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Empty } from '@/ui/kit';
import { OrganizationSwitcher } from '@/ui/organizations';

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
      <header className="border-b border-rule bg-paper px-6 pt-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl">{t('Settings', 'Réglages')}</h1>
          {/* On large screens it sits at the bottom of the yellow cover. */}
          <OrganizationSwitcher className="h-9 border border-field px-3 font-semibold lg:hidden" />
        </div>
        <nav className="mt-3 flex gap-5 overflow-x-auto" aria-label={t('Settings', 'Réglages')}>
          {tabs.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={path.startsWith(href) ? 'page' : undefined}
              className={`border-b-[3px] pb-2.5 font-semibold ${path.startsWith(href) ? 'border-cover' : 'border-transparent text-soft hover:text-ink'}`}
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
        <div className="mx-auto max-w-4xl px-6 py-7">{children}</div>
      )}
    </>
  );
}
