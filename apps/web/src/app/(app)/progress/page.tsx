'use client';
import { useMyReviews, useProgress } from '@/lib/conversation';
import { useT } from '@/lib/i18n';
import { Failure, PageHeader, Skeleton } from '@/ui/kit';
import { Focus } from './focus';
import { Acquired, Preference, Received, SwitchedOff, Usual } from './side';

/** Private: no colleague and no manager can open what this person sees here. */
export default function ProgressPage() {
  const t = useT();
  const { data: progress, isPending, isError, refetch } = useProgress();
  const { data: reviews = [] } = useMyReviews();
  return (
    <>
      <PageHeader title={t('Progress', 'Progrès')}>
        <p className="text-soft">
          {t(
            'Only you can open this page. No manager sees it.',
            'Cette page n’est visible que par vous. Aucun responsable ne la voit.',
          )}
        </p>
      </PageHeader>
      {isPending && <Skeleton rows={6} />}
      {isError && <Failure onRetry={refetch} />}
      {progress && (
        <div className="grid max-w-[1200px] gap-x-12 gap-y-8 px-6 py-6 max-lg:px-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          {progress.off ? <SwitchedOff /> : <Focus progress={progress} />}
          <div className="grid content-start gap-8">
            {progress.acquired.length > 0 && <Acquired skills={progress.acquired} />}
            <Received reviews={reviews} />
            {progress.usual && <Usual metrics={progress.usual} />}
            {!progress.off && <Preference />}
          </div>
        </div>
      )}
    </>
  );
}
