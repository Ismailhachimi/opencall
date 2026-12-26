'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Empty, PageHeader } from '@/ui/kit';

export default function ReportPage() {
  const t = useT();
  const supervisor = useCan('supervisor');
  return (
    <>
      <PageHeader title={t('Report', 'Rapport')}>
        {supervisor && (
          <Link href="/analytics" className="link">
            {t('Analytics', 'Statistiques')}
          </Link>
        )}
      </PageHeader>
      {supervisor ? (
        <Empty title={t('No weekly report yet', 'Pas encore de rapport de la semaine')}>
          {t(
            'Until then, the analytics count every call.',
            'D’ici là, les statistiques comptent chaque appel.',
          )}
        </Empty>
      ) : (
        <Empty title={t('Supervisors only', 'Réservé aux superviseurs')} />
      )}
    </>
  );
}
