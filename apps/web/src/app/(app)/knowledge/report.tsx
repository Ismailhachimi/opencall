'use client';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { at, useRefresh } from './data';
import { useStart } from './draft';

/** Nothing answers this question: write the page, or tell those who can. */
export function Report({ question }: { question: string }) {
  const t = useT();
  const router = useRouter();
  const writes = useCan('supervisor');
  const refresh = useRefresh();
  const report = useMutation({
    mutationFn: () => post('/knowledge/gaps', { question }),
    onSuccess: refresh,
  });
  if (question.trim().length < 3) return null;
  if (writes)
    return (
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          useStart.setState({ question });
          router.push(at.write());
        }}
      >
        {t('Write this page', 'Écrire cette page')}
      </Button>
    );
  if (report.isSuccess)
    return (
      <p role="status" className="text-soft">
        {t('Reported to your supervisors.', 'Signalé à vos superviseurs.')}
      </p>
    );
  return (
    <Button size="sm" variant="secondary" busy={report.isPending} onClick={() => report.mutate()}>
      {t('Report that a page is missing', 'Signaler qu’il manque une page')}
    </Button>
  );
}
