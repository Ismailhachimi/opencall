'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useSideBySide } from '@/lib/media';
import { forgetLastCall, useLastCall } from '@/phone/last-call';
import { usePhone } from '@/phone/store';
import { Empty } from '@/ui/kit';
import { PretendCall, useCanPretend } from '../settings/numbers/pretend-call';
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
  const wide = useSideBySide();
  const canPretend = useCanPretend();
  const ringing = usePhone((s) => s.live.ringing[0]?.id);
  const { chosen, phone, select, leave } = useOpenCall();
  // Without a choice, the sheet follows the phone. Alone on the screen, it waits for the answer.
  const shown = chosen ?? phone ?? (wide ? ringing : undefined) ?? null;
  /** What is left to handle, from top to bottom. Kept while the sheet hides the list. */
  const queue = useRef<string[]>([]);
  const [moved, setMoved] = useState<string>();
  const advanced = !!moved && shown === moved;
  // The next one may be out of sight. Only then: a call that ends must not move the list somebody reads.
  useEffect(() => {
    if (advanced && moved)
      document.querySelector('[data-row][aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [advanced, moved]);
  const next = (done: string) => {
    const at = queue.current.indexOf(done);
    if (at < 0) return undefined;
    const others = [...queue.current.slice(at + 1), ...queue.current.slice(0, at)];
    return others.find((id) => id !== done);
  };
  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)] xl:grid-cols-[560px_minmax(0,1fr)]">
      {(wide || !shown) && <CallList selected={shown} onSelect={select} queue={queue} />}
      {shown ? (
        <PersonSheet
          key={shown}
          id={shown}
          onClose={wide ? undefined : leave}
          // It has replaced what had the focus. A sheet that the phone opens takes nothing away.
          focus={advanced || (!wide && shown === chosen)}
          next={() => next(shown)}
          onNext={(id) => {
            setMoved(id);
            select(id);
          }}
        />
      ) : (
        wide &&
        (canPretend ? (
          <div className="px-6 py-10">
            <PretendCall main />
          </div>
        ) : (
          <Empty title={t('Pick a call', 'Choisissez un appel')}>
            {t(
              'Who the person is, what was said and what is left to do open here.',
              'Qui est la personne, ce qui s’est dit et ce qui reste à faire s’ouvrent ici.',
            )}
          </Empty>
        ))
      )}
    </div>
  );
}

/**
 * Which call is open. `chosen`: the one of the address, until a call of ours begins. From there the sheet is that of
 * the person on the phone: a note must never land on somebody else. `phone`: our call, then the one that has just
 * ended, to say why the person called.
 */
function useOpenCall() {
  const router = useRouter();
  const address = useSearchParams().get('call');
  const current = usePhone((s) => s.live.current?.id);
  const [choice, setChoice] = useState({ address, during: current });
  // Decided while drawing: with an effect, the wrong sheet would stay open for a moment.
  if (choice.address !== address) setChoice({ address, during: current });
  const stale = !!current && choice.during !== current;
  useEffect(() => {
    if (stale && address) router.replace('/inbox', { scroll: false });
  }, [stale, address, router]);

  const ended = useLastCall((s) => s.id);
  /** The sheet of the phone that this person has closed, to see the list. It comes back when the call ends. */
  const [closed, setClosed] = useState<string>();

  return {
    chosen: stale ? null : address,
    phone: current ? (current === closed ? undefined : current) : ended,
    select: (id: string) => {
      if (!current) forgetLastCall();
      setChoice((c) => ({ ...c, during: current }));
      router.replace(`/inbox?call=${id}`, { scroll: false });
    },
    leave: () => {
      if (current) setClosed(current);
      else forgetLastCall();
      router.replace('/inbox', { scroll: false });
    },
  };
}
