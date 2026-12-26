'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useSideBySide } from '@/lib/media';
import { usePhone } from '@/phone/store';
import { Empty } from '@/ui/kit';
import { CallList } from './list';
import { PersonSheet } from './person-sheet';

export default function InboxPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

/** The list, and the person. Side by side when there is room, otherwise one or the other. */
function Inbox() {
  const t = useT();
  const router = useRouter();
  const selected = useSearchParams().get('call');
  const wide = useSideBySide();
  const live = usePhone((s) => s.live);
  const ended = useJustEnded(live.current?.id, !!live.current?.answeredAt);
  const select = (id: string | null) =>
    router.replace(id ? `/inbox?call=${id}` : '/inbox', { scroll: false });
  // Without a choice, the sheet follows the phone.
  const shown = selected ?? (wide ? (live.current?.id ?? ended ?? live.ringing[0]?.id ?? null) : null);
  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)] xl:grid-cols-[560px_minmax(0,1fr)]">
      {(wide || !shown) && <CallList selected={shown} onSelect={select} />}
      {shown ? (
        <PersonSheet key={shown} id={shown} onClose={wide ? undefined : () => select(null)} />
      ) : (
        wide && (
          <Empty title={t('Pick a call', 'Choisissez un appel')}>
            {t(
              'Who the person is, what was said and what is left to do open here.',
              'Qui est la personne, ce qui s’est dit et ce qui reste à faire s’ouvrent ici.',
            )}
          </Empty>
        )
      )}
    </div>
  );
}

/** The conversation that has just finished on this screen: its sheet stays, to say why the person called. */
function useJustEnded(id: string | undefined, talked: boolean) {
  const last = useRef<string>(undefined);
  const [ended, setEnded] = useState<string>();
  useEffect(() => {
    if (id) {
      last.current = talked ? id : undefined;
      setEnded(undefined);
    } else setEnded(last.current);
  }, [id, talked]);
  return ended;
}
