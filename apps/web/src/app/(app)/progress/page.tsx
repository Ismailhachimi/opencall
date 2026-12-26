'use client';
import { useT } from '@/lib/i18n';
import { Empty, PageHeader } from '@/ui/kit';

/** Private: no colleague and no manager can open what this person sees here. */
export default function ProgressPage() {
  const t = useT();
  return (
    <>
      <PageHeader title={t('Progress', 'Progrès')} />
      <Empty title={t('Nothing to work on yet', 'Rien à travailler pour l’instant')}>
        {t(
          'When your calls are transcribed, this page shows one thing to work on each week. Only you can open it.',
          'Quand vos appels sont transcrits, cette page propose un point à travailler par semaine. Vous seul pouvez l’ouvrir.',
        )}
      </Empty>
    </>
  );
}
