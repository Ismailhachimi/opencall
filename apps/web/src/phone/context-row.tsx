'use client';
import type { LiveState } from '@opencall/contracts';
import { MicOff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ComponentProps, type ReactNode, useState } from 'react';
import { asksWhy, clock, phoneName } from '@/lib/format';
import { type T, useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { secondsSince, useNow } from '@/lib/now';
import { useActiveCalls, useCall, useMe } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { forgetLastCall, useLastCall } from './last-call';
import { PauseLeft, Ready } from './pause';
import { Notice } from './recording-panel';
import { run } from './run';
import * as phone from './store';
import { type MicError, usePhone } from './store';

type Current = NonNullable<LiveState['current']>;
type Ringing = LiveState['ringing'][number];

/**
 * One line under the bar, for the one thing that needs an answer. In order: microphone, server, other window,
 * transfer, notice to give, second call. Somebody who listens to a colleague's call sees it as long as it lasts.
 */
export function ContextRow() {
  const { live, known, online, micError, audioCallId, busy, listening } = usePhone();
  const { current, ringing } = live;
  const desk = useDesk();
  const [ignored, setIgnored] = useState<string[]>([]);
  const others = (current ? ringing : ringing.slice(1)).filter((c) => !ignored.includes(c.id));
  const first = (): ReactNode => {
    if (micError) return <Microphone error={micError} dark={!!current} />;
    if (!online && known) return <Lost dark={!!current} />;
    if (current && audioCallId !== current.id && !busy) return <Elsewhere />;
    if (current?.transfer) return <Transfer call={current} />;
    if (current && toAnnounce(current)) return <Announce call={current} />;
    return null;
  };
  const row = first();
  const heard = listening && <Listening callId={listening} />;
  if (row) {
    return (
      <>
        {row}
        {heard}
      </>
    );
  }
  if (current) {
    return others[0] ? (
      <Another call={others[0]} busy onIgnore={() => setIgnored((l) => [...l, others[0]!.id])} />
    ) : null;
  }
  return (
    <>
      {heard}
      {others.map((call) => (
        <Another key={call.id} call={call} />
      ))}
      {!ringing.length && <Ended />}
      {!ringing.length && !desk && live.pausedUntil && (
        <Row dark={false} role="status" actions={<Ready />}>
          <PauseLeft until={live.pausedUntil} />
        </Row>
      )}
    </>
  );
}

/** We called, and the person has not been told that the call may be recorded. */
export const toAnnounce = (call: Current) =>
  call.direction === 'outbound' &&
  call.status === 'in_progress' &&
  call.capture === 'eligible' &&
  !call.noticeGiven;

/** `dark`: under a call in progress, with the yellow edge that says "now". */
function Row({
  dark = true,
  children,
  actions,
  ...props
}: ComponentProps<'div'> & { dark?: boolean; actions?: ReactNode }) {
  return (
    <div
      {...props}
      className={`relative flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 py-1.5 pl-4 pr-4 lg:pl-[88px] ${
        dark
          ? 'border-t border-bar-line bg-bar-key text-on-bar [--focus:var(--on-bar)]'
          : 'border-b border-rule bg-paper text-ink'
      }`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${dark ? 'bg-signal' : 'bg-field'}`} />
      <p className="min-w-0 flex-1 basis-64">{children}</p>
      {actions && <span className="flex flex-wrap gap-2">{actions}</span>}
    </div>
  );
}
/** `main`: the one that moves the call forward. */
const Action = ({ main, className = '', ...props }: ComponentProps<'button'> & { main?: boolean }) => (
  <button
    type="button"
    {...props}
    className={`h-8 whitespace-nowrap rounded-md border px-3 font-semibold disabled:text-on-bar-soft max-lg:h-11 ${
      main
        ? 'border-on-bar bg-on-bar text-on-signal disabled:bg-transparent'
        : 'border-on-bar-soft hover:bg-bar-line'
    } ${className}`}
  />
);

function Microphone({ error, dark }: { error: MicError; dark: boolean }) {
  const t = useT();
  return (
    <Row dark={dark} role="alert">
      <MicOff size={16} className={`mr-2 inline align-[-3px] ${dark ? 'text-bar-rec' : 'text-stop'}`} />
      {error === 'denied'
        ? t(
            'Your browser blocks the microphone. Allow it from the icon next to the address, then try again.',
            'Votre navigateur bloque le micro. Autorisez-le depuis l’icône à côté de l’adresse, puis réessayez.',
          )
        : error === 'missing'
          ? t(
              'No microphone found. Plug one in and try again.',
              'Aucun micro trouvé. Branchez-en un et réessayez.',
            )
          : t(
              'The microphone does not start. Another application may be using it.',
              'Le micro ne démarre pas. Une autre application l’utilise peut-être.',
            )}
    </Row>
  );
}

function Lost({ dark }: { dark: boolean }) {
  const t = useT();
  return (
    <Row dark={dark} role="status">
      {t('Connecting to the server…', 'Connexion au serveur…')}{' '}
      <span className={dark ? 'text-on-bar-soft' : 'text-soft'}>
        {dark
          ? t('Your conversation goes on.', 'Votre conversation continue.')
          : t('Calls do not ring here for now.', 'Les appels ne sonnent pas ici pour l’instant.')}
      </span>
    </Row>
  );
}

function Elsewhere() {
  const t = useT();
  return (
    <Row
      actions={
        <Action main onClick={() => run(phone.takeOver)}>
          {t('Bring it here', 'Le prendre ici')}
        </Action>
      }
    >
      {t('This call is open in another window.', 'Cet appel est ouvert dans une autre fenêtre.')}
    </Row>
  );
}

function Transfer({ call }: { call: Current }) {
  const t = useT();
  const busy = usePhone((s) => s.busy);
  const { data: me } = useMe();
  const transfer = call.transfer!;
  const consulted = transfer.to.id === me?.member?.id;
  return (
    <Row
      role="status"
      actions={
        <>
          {transfer.status === 'accepted' && (
            <Action main disabled={busy} onClick={() => run(() => phone.finishTransfer('complete'))}>
              {consulted ? t('Take the call', 'Prendre l’appel') : t('Hand over', 'Passer l’appel')}
            </Action>
          )}
          <Action disabled={busy} onClick={() => run(() => phone.finishTransfer('cancel'))}>
            {t('Cancel', 'Annuler')}
          </Action>
        </>
      }
    >
      <b className="font-semibold">
        {consulted
          ? t(
              `${transfer.from.name} wants to hand you this call`,
              `${transfer.from.name} veut vous passer cet appel`,
            )
          : transfer.status === 'pending'
            ? t(`Ringing ${transfer.to.name}…`, `${transfer.to.name} : ça sonne…`)
            : t(`You are talking to ${transfer.to.name}`, `Vous parlez à ${transfer.to.name}`)}
      </b>{' '}
      <span className="text-on-bar-soft lg:ml-3">
        {t(
          'The caller hears music and cannot hear you.',
          'L’appelant écoute la musique et ne vous entend pas.',
        )}
      </span>
    </Row>
  );
}

/** We hung up on another page than that of the calls: the question of the end is asked here, once. */
function Ended() {
  const t = useT();
  const { data: me } = useMe();
  const page = usePathname();
  const id = useLastCall((s) => s.id);
  const { data: call } = useCall(id ?? null);
  if (!id || !call || !asksWhy(call, me?.member?.id)) return null;
  if (page.startsWith('/inbox') || page === `/calls/${id}`) return null;
  const who = call.contact?.name ?? phoneName(call.remote, me?.workspace?.country, t);
  return (
    <Row
      dark={false}
      role="status"
      data-testid="ended"
      actions={
        <>
          <Link
            href="/inbox"
            className="flex h-8 items-center rounded-md bg-ink px-3 font-semibold text-paper max-lg:h-11"
          >
            {t('Write it down', 'Le noter')}
          </Link>
          <Button variant="ghost" onClick={forgetLastCall}>
            {t('Not now', 'Pas maintenant')}
          </Button>
        </>
      }
    >
      <span className="num">
        {t(
          `Your call with ${who} has ended. Why this call?`,
          `Votre appel avec ${who} est terminé. Pourquoi cet appel ?`,
        )}
      </span>
    </Row>
  );
}

/** Whose conversation we hear, on every page: a sound without its Stop button would follow us all day. */
function Listening({ callId }: { callId: string }) {
  const t = useT();
  const { data: calls } = useActiveCalls();
  const country = useMe().data?.workspace?.country;
  const call = calls?.find((c) => c.id === callId);
  const who = call && (call.contact?.name ?? phoneName(call.remote, country, t));
  return (
    <Row
      dark={false}
      role="status"
      data-testid="listening"
      actions={
        <Button variant="secondary" onClick={phone.stopListening}>
          {t('Stop', 'Arrêter')}
        </Button>
      }
    >
      <b className="num font-semibold">
        {call?.agent
          ? t(
              `You are listening to ${call.agent.name} with ${who}`,
              `Vous écoutez ${call.agent.name} avec ${who}`,
            )
          : t('You are listening to a call', 'Vous écoutez un appel')}
      </b>{' '}
      <span className="text-soft lg:ml-3">{t('They cannot hear you.', 'On ne vous entend pas.')}</span>
    </Row>
  );
}

function Announce({ call }: { call: Current }) {
  const t = useT();
  const busy = usePhone((s) => s.busy);
  return (
    <Row
      actions={
        <>
          <Action main disabled={busy} onClick={() => run(() => phone.recording('start'))}>
            {t('Told, record', 'Prévenu, enregistrer')}
          </Action>
          <Action disabled={busy} onClick={() => run(() => phone.recording('refuse'))}>
            {t('Do not record', 'Ne pas enregistrer')}
          </Action>
        </>
      }
    >
      <span className="text-on-bar-soft">{t('Say:', 'Dites :')}</span> <Notice call={call} />
    </Row>
  );
}

/** Words for who calls, and why it rings here. */
export function ringText(call: Ringing, t: T, now: number) {
  const line = call.number?.label ?? '';
  const since = clock(secondsSince(call.startedAt, now));
  if (call.ring.kind === 'transfer')
    return t(`${call.ring.from} transfers a call`, `${call.ring.from} vous transfère un appel`);
  if (call.ring.kind === 'transfer_return') return t('Transfer not answered', 'Transfert sans réponse');
  return t(`${line}, ringing for ${since}`, `${line} sonne depuis ${since}`);
}

function Another({ call, busy, onIgnore }: { call: Ringing; busy?: boolean; onIgnore?: () => void }) {
  const t = useT();
  const now = useNow();
  const waiting = usePhone((s) => s.busy);
  const country = useMe().data?.workspace?.country;
  return (
    <Row
      data-testid={busy ? 'incoming' : 'incoming-next'}
      actions={
        busy ? (
          <>
            <Action onClick={onIgnore}>{t('Let it ring', 'Laisser sonner')}</Action>
            <Action onClick={() => run(() => phone.decline(call.id))}>{t('Decline', 'Refuser')}</Action>
          </>
        ) : (
          <>
            <Action
              disabled={waiting}
              onClick={() => run(() => phone.answer(call.id))}
              className="border-go bg-go text-white"
            >
              {t('Answer', 'Répondre')}
            </Action>
            <Action onClick={() => run(() => phone.decline(call.id))}>{t('Decline', 'Refuser')}</Action>
          </>
        )
      }
    >
      <b className="num mr-3 font-semibold">{call.contact?.name ?? phoneName(call.remote, country, t)}</b>
      <span className="num">{ringText(call, t, now)}.</span>{' '}
      {busy && t('Finish your call to answer.', 'Terminez votre appel pour répondre.')}
    </Row>
  );
}
