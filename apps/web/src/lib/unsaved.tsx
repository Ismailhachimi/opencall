'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Confirm } from '@/ui/confirm';
import { useT } from './i18n';

/**
 * Asks before somebody loses what they wrote: on a link, on Back, and when the tab closes.
 * Draw `question`, and call `leave` to go somewhere once the text is saved or given up.
 */
export function useUnsaved(dirty: boolean, title: string) {
  const t = useT();
  const router = useRouter();
  const [wanted, setWanted] = useState<(() => void) | null>(null);
  const free = useRef(false);
  /** We added an entry to the history, so that Back stays on this page. */
  const guarded = useRef(false);

  const leave = useCallback(
    async (href: string) => {
      free.current = true;
      if (guarded.current) {
        guarded.current = false;
        await new Promise<void>((resolve) => {
          window.addEventListener('popstate', () => resolve(), { once: true });
          setTimeout(resolve, 500);
          history.back();
        });
      }
      router.replace(href, { scroll: false });
    },
    [router],
  );

  useEffect(() => {
    if (!dirty) {
      // Saved, and still here: the added entry would make Back do nothing once.
      if (guarded.current) {
        guarded.current = false;
        history.back();
      }
      return;
    }
    free.current = false;
    if (!guarded.current) {
      history.pushState(null, '', location.href);
      guarded.current = true;
    }
    const unload = (e: BeforeUnloadEvent) => {
      if (!free.current) e.preventDefault();
    };
    const click = (e: MouseEvent) => {
      if (free.current || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      if (link.origin !== location.origin || link.href === location.href) return;
      e.preventDefault();
      e.stopPropagation();
      const href = link.href.slice(location.origin.length);
      setWanted(() => () => void leave(href));
    };
    const back = () => {
      if (free.current) return;
      history.pushState(null, '', location.href);
      setWanted(() => () => {
        free.current = true;
        guarded.current = false;
        history.go(-2);
      });
    };
    window.addEventListener('beforeunload', unload);
    window.addEventListener('popstate', back);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('popstate', back);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, leave]);

  const question = (
    <Confirm
      open={!!wanted}
      title={title}
      action={t('Leave without saving', 'Quitter sans enregistrer')}
      cancel={t('Keep writing', 'Continuer à écrire')}
      danger
      onClose={() => setWanted(null)}
      onConfirm={() => {
        setWanted(null);
        wanted?.();
      }}
    >
      <p>{t('What you wrote here would be lost.', 'Ce que vous avez écrit ici serait perdu.')}</p>
    </Confirm>
  );
  return { question, leave };
}
