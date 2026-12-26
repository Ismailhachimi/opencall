'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { Confirm } from './parts';

/** Asks before leaving a form with changes: a link of the application, the button of the page, or the browser. */
export function useUnsaved(dirty: boolean) {
  const t = useT();
  const router = useRouter();
  const [next, setNext] = useState<{ go: () => void } | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
    const clicked = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
      if (!link || link.target || e.metaKey || e.ctrlKey || e.shiftKey || link.origin !== location.origin)
        return;
      e.preventDefault();
      e.stopPropagation();
      setNext({ go: () => router.push(link.pathname + link.search) });
    };
    window.addEventListener('beforeunload', leaving);
    // Before the router sees the click.
    document.addEventListener('click', clicked, true);
    return () => {
      window.removeEventListener('beforeunload', leaving);
      document.removeEventListener('click', clicked, true);
    };
  }, [dirty, router]);
  const leave = useCallback((go: () => void) => (dirty ? setNext({ go }) : go()), [dirty]);
  const question = (
    <Confirm
      open={!!next}
      onClose={() => setNext(null)}
      title={t('Leave without saving?', 'Quitter sans enregistrer ?')}
      action={t('Leave', 'Quitter')}
      onConfirm={() => {
        next?.go();
        setNext(null);
      }}
    >
      <p>{t('Your changes will be lost.', 'Vos changements seront perdus.')}</p>
    </Confirm>
  );
  return { leave, question };
}
