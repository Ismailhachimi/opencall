'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { AuthPage } from '@/ui/auth-page';

/** Any address that leads nowhere. */
export default function NotFound() {
  const t = useT();
  return (
    <AuthPage
      title={t('This page does not exist', 'Cette page n’existe pas')}
      intro={t(
        'The address is wrong, or the page was moved.',
        'L’adresse est fausse, ou la page a été déplacée.',
      )}
    >
      <Link
        href="/"
        className="inline-flex h-8 items-center rounded-md border border-ink bg-ink px-3 font-semibold text-paper hover:border-soft hover:bg-soft max-lg:h-11 max-lg:px-4"
      >
        {t('Open OpenCall', 'Ouvrir OpenCall')}
      </Link>
    </AuthPage>
  );
}
