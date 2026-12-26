'use client';
import { useT } from '@/lib/i18n';
import { Empty, PageHeader } from '@/ui/kit';

export default function KnowledgePage() {
  const t = useT();
  return (
    <>
      <PageHeader title={t('Knowledge', 'Savoir')} />
      <Empty title={t('No page yet', 'Pas encore de page')}>
        {t(
          'The pages written here can be searched during a call.',
          'Les pages écrites ici se retrouvent pendant un appel.',
        )}
      </Empty>
    </>
  );
}
