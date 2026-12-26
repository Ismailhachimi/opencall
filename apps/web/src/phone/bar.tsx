'use client';
import { formatPhone, type MemberPresence } from '@opencall/contracts';
import {
  Circle,
  CircleDot,
  CirclePause,
  Grid3x3,
  type LucideIcon,
  Mic,
  MicOff,
  Pause,
  PhoneForwarded,
  Play,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clock, phoneName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { secondsSince, useNow } from '@/lib/now';
import { useCan, useMe, useMembers } from '@/lib/queries';
import { Panel, Tooltip } from '@/ui/kit';
import { Logo } from '@/ui/logo';
import { ContextRow, ringText } from './context-row';
import { DIAL_FORM, DialField, useDialing } from './dial-field';
import { focusField, useDialer } from './dialer';
import { Keypad } from './keypad';
import { useRememberLastCall } from './last-call';
import { RecordingPanel, useCaptureName } from './recording-panel';
import { run } from './run';
import { justTyped, useShortcut } from './shortcuts';
import * as phone from './store';
import { Trace } from './trace';
import { TransferPanel } from './transfer-panel';
import { type Mode, useCallState, useLastReason, useStatus, useWho } from './use-call';

type PanelName = 'keys' | 'transfer' | 'recording';

/** Page colour: nothing happens. Yellow: it rings. Dark: a call. */
const SURFACE: Record<Mode, string> = {
  idle: 'border-b border-rule bg-sheet text-ink',
  ringing: 'bg-signal text-on-signal [--focus:var(--on-signal)]',
  calling: 'bg-bar text-on-bar [--focus:var(--on-bar)]',
  talking: 'bg-bar text-on-bar [--focus:var(--on-bar)]',
  held: 'bg-bar text-on-bar [--focus:var(--on-bar)]',
};

/** The phone, on top of every screen. It draws what the server says, and computes nothing. */
export function PhoneBar() {
  const t = useT();
  const desk = useDesk();
  const { mode, ringing, current } = useCallState();
  const root = useRef<HTMLElement>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const inside = useRef(false);
  const keys = useKeys(panel, setPanel);
  useRememberLastCall();
  useEffect(() => useDialer.setState({ from: localStorage.getItem('opencall:number') ?? '' }), []);

  // A panel belongs to one call, in one state.
  const callId = current?.id;
  const inTransfer = !!current?.transfer;
  useEffect(() => setPanel(null), [callId, inTransfer, mode === 'idle' || mode === 'ringing']);

  // The control that had the focus may be gone in the new state: the bar keeps it, so that Enter still answers.
  useLayoutEffect(() => {
    if (inside.current && document.activeElement === document.body) root.current?.focus();
  }, [mode]);

  useShortcut('/', focusField, mode === 'idle');
  useShortcut('A', () => ringing && run(() => phone.answer(ringing.id)), mode === 'ringing');
  useShortcut(
    'Shift+X',
    () => (ringing ? run(() => phone.decline(ringing.id)) : run(phone.hangup)),
    mode !== 'idle',
  );

  return (
    // Above the page: its panels open over it.
    <div className="relative z-20">
      <section
        ref={root}
        aria-label={t('Phone', 'Téléphone')}
        tabIndex={-1}
        data-testid={mode === 'ringing' ? 'incoming' : current ? 'current-call' : undefined}
        data-state={mode}
        onFocus={() => {
          inside.current = true;
        }}
        onBlur={(e) => {
          // A control that was removed did not give the focus away: the person did not move.
          const { target } = e;
          queueMicrotask(() => {
            if (target.isConnected && document.activeElement !== target) {
              inside.current = !!root.current?.contains(document.activeElement);
            }
          });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === root.current && ringing && !justTyped()) {
            run(() => phone.answer(ringing.id));
          }
        }}
        // The bar takes the focus by itself. Only while it rings does that mean something: Enter answers.
        className={`focus-inset relative ${mode === 'ringing' ? '' : 'outline-none'} ${SURFACE[mode]}`}
      >
        {desk ? <Desk keys={keys} /> : <Pocket keys={keys} />}
        {panel && <OpenPanel name={panel} onClose={() => setPanel(null)} />}
      </section>
      <ContextRow />
      <Announcer />
    </div>
  );
}

/** Says once, for a screen reader, that somebody calls. The bar itself would repeat its timer all day. */
function Announcer() {
  const t = useT();
  const { ringing } = useCallState();
  const country = useMe().data?.workspace?.country;
  const who = ringing && (ringing.contact?.name ?? phoneName(ringing.remote, country, t));
  return (
    <p role="alert" className="sr-only">
      {who && t(`${who} is calling.`, `${who} vous appelle.`)}
    </p>
  );
}

/** Only what can be used now. What stays from one state to the next keeps its place. */
function Desk({ keys }: { keys: KeyView[] }) {
  const { mode, ringing, current } = useCallState();
  const call = current ?? ringing;
  return (
    <div className="flex h-16">
      <span className="grid w-18 shrink-0 place-items-center">
        <Logo plain={mode === 'ringing'} />
      </span>
      <div className="flex w-60 shrink-0 items-center px-4 xl:w-79 xl:pr-6">
        {call ? <Who call={call} dark={!!current} /> : <DialField className="w-full" />}
      </div>
      <div className="w-30 shrink-0">
        <GreenSlot />
      </div>
      <div className="@container flex min-w-0 flex-1 items-center gap-6 px-5">
        <Middle />
      </div>
      {current && keys.map((key) => <Key key={key.name} {...key} />)}
      {call && (
        <div className="w-28 shrink-0 xl:w-32">
          <RedSlot />
        </div>
      )}
    </div>
  );
}

/** Below 1024 px. Ringing fills the screen, a call keeps the top of it. */
function Pocket({ keys }: { keys: KeyView[] }) {
  const { ringing, current } = useCallState();
  if (ringing) return <FullRinging call={ringing} />;
  if (!current) {
    return (
      <div className="px-4 py-2">
        <div className="flex gap-2">
          <DialField className="min-w-0 flex-1" />
          <span className="flex w-24">
            <GreenSlot />
          </span>
        </div>
        <PocketLine />
      </div>
    );
  }
  return (
    <>
      <div className="grid h-16 grid-cols-[104px_minmax(0,1fr)_auto]">
        <RedSlot />
        <div className="flex min-w-0 items-center px-4">
          <Who call={current} dark />
        </div>
        <Status className="pr-4 text-right" />
      </div>
      <div className="flex h-14 border-t border-bar-line">
        {keys.map((key) => (
          <Key key={key.name} {...key} />
        ))}
      </div>
    </>
  );
}

function Who({ call, dark }: { call: Parameters<typeof useWho>[0]; dark: boolean }) {
  const { name, detail } = useWho(call);
  return (
    <Tooltip label={[name, detail].filter(Boolean).join(', ')}>
      <span className="block min-w-0">
        <span className="num block truncate text-xl font-semibold max-lg:text-lg">{name}</span>
        <span className={`num block truncate text-sm ${dark ? 'text-on-bar-soft' : 'text-on-signal-soft'}`}>
          {detail}
        </span>
      </span>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- The two slots

const SLOT =
  'flex w-full items-center justify-center text-md font-semibold text-white max-lg:min-h-11 max-lg:rounded-md lg:h-full';

/** Call, then Answer, then the timer: a second click on Answer cannot hang up. */
function GreenSlot() {
  const t = useT();
  const { mode, ringing, busy } = useCallState();
  if (mode === 'idle') {
    return (
      <button
        key="call"
        type="submit"
        form={DIAL_FORM}
        disabled={busy}
        className={`${SLOT} bg-go [--focus:var(--white)]`}
      >
        {t('Call', 'Appeler')}
      </button>
    );
  }
  if (mode === 'ringing') {
    return (
      <Tooltip label={t('Answer', 'Répondre')} shortcut="A">
        <button
          key="answer"
          type="button"
          disabled={busy}
          aria-keyshortcuts="A"
          onClick={() => run(() => phone.answer(ringing!.id))}
          className={`${SLOT} bg-go disabled:text-white [--focus:var(--white)]`}
        >
          {t('Answer', 'Répondre')}
        </button>
      </Tooltip>
    );
  }
  return <Status className="pl-4" />;
}

function Status({ className = '' }: { className?: string }) {
  const { mode } = useCallState();
  const status = useStatus();
  if (!status) return null;
  return (
    <span className={`flex h-full min-w-0 flex-col justify-center ${className}`}>
      <span
        data-testid="call-timer"
        className={`timer text-timer max-lg:text-lg ${status.counting ? '' : 'text-on-bar-soft'}`}
      >
        {status.timer}
      </span>
      <span
        data-testid="call-status"
        className={`whitespace-nowrap text-sm ${
          status.calm ? 'text-bar-live' : mode === 'held' ? 'text-signal' : 'text-on-bar-soft'
        }`}
      >
        {status.text}
      </span>
    </span>
  );
}

/** Hang up and Decline are the same place, always. */
function RedSlot() {
  const t = useT();
  const { ringing, busy } = useCallState();
  const label = ringing ? t('Decline', 'Refuser') : t('Hang up', 'Raccrocher');
  return (
    <Tooltip label={label} shortcut={t('Shift X', 'Maj X')}>
      <button
        type="button"
        disabled={busy}
        aria-keyshortcuts="Shift+X"
        // The second click of a double click was meant for what was here before.
        onClick={(e) => {
          if (e.detail > 1) return;
          run(() => (ringing ? phone.decline(ringing.id) : phone.hangup()));
        }}
        className="flex h-full w-full items-center justify-center bg-end text-md font-semibold text-white [--focus:var(--white)]"
      >
        {label}
      </button>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- The keys of a call

interface KeyView {
  name: string;
  label: string;
  shortcut: string;
  icon: LucideIcon;
  tone?: string;
  /** Cannot be used now. */
  off: boolean;
  /** Something is on: the key is inverted. */
  pressed?: boolean;
  /** Opens a panel. */
  open?: boolean;
  act: () => void;
}

function useKeys(panel: PanelName | null, setPanel: (panel: PanelName | null) => void): KeyView[] {
  const t = useT();
  const { mode, current, muted, here } = useCallState();
  const capture = current?.capture ?? 'none';
  const name = useCaptureName(capture);
  const talking = mode === 'talking' || mode === 'held';
  const held = mode === 'held' && !current?.transfer;
  const toggle = (which: PanelName) => () => setPanel(panel === which ? null : which);
  const recorded: KeyView = {
    name: 'recording',
    label: name,
    shortcut: 'R',
    icon: capture === 'recording' ? CircleDot : capture === 'paused' ? CirclePause : Circle,
    tone: capture === 'recording' ? 'text-bar-rec' : capture === 'paused' ? 'text-signal' : undefined,
    off: !here || !talking || capture === 'none' || capture === 'refused',
    open: panel === 'recording',
    act: toggle('recording'),
  };
  const mute: KeyView = {
    name: 'mute',
    label: muted ? t('Muted', 'Coupé') : t('Mute', 'Muet'),
    shortcut: 'M',
    icon: muted ? MicOff : Mic,
    off: !here,
    pressed: muted,
    act: () => run(phone.toggleMute),
  };
  const hold: KeyView = {
    name: 'hold',
    label: held ? t('Resume', 'Reprendre') : t('Hold', 'Attente'),
    shortcut: 'H',
    icon: held ? Play : Pause,
    off: !here || !talking || !!current?.transfer,
    pressed: held,
    act: () => run(() => phone.hold(!current?.onHold)),
  };
  const digits: KeyView = {
    name: 'keys',
    label: t('Keypad', 'Clavier'),
    shortcut: 'K',
    icon: Grid3x3,
    off: !here,
    open: panel === 'keys',
    act: toggle('keys'),
  };
  const transfer: KeyView = {
    name: 'transfer',
    label: t('Transfer', 'Transférer'),
    shortcut: 'T',
    icon: PhoneForwarded,
    off: !here || !talking || !!current?.transfer,
    open: panel === 'transfer',
    act: toggle('transfer'),
  };
  const busy = phone.usePhone((s) => s.busy);
  const on = (key: KeyView) => !key.off && !busy;
  useShortcut('M', mute.act, on(mute));
  useShortcut('H', hold.act, on(hold));
  useShortcut('K', digits.act, on(digits));
  useShortcut('T', transfer.act, on(transfer));
  useShortcut('R', recorded.act, on(recorded));
  // Until somebody answers, there is nothing to hold, transfer or record. These come first in the row: the others keep
  // their place.
  return [...(talking ? [...(capture === 'none' ? [] : [recorded]), hold, transfer] : []), mute, digits];
}

function Key({ label, shortcut, icon: Icon, tone, off, pressed, open, act }: KeyView) {
  const busy = phone.usePhone((s) => s.busy);
  const look = off
    ? 'text-on-bar-soft'
    : pressed || open
      ? 'bg-on-bar text-on-signal [--focus:var(--on-signal)]'
      : 'bg-bar-key hover:bg-bar-line';
  return (
    <Tooltip label={label} shortcut={off ? undefined : shortcut}>
      <button
        type="button"
        aria-keyshortcuts={shortcut}
        aria-pressed={pressed}
        aria-expanded={open}
        disabled={off || busy}
        onClick={act}
        className={`flex min-w-0 flex-col items-center justify-center gap-1 border-l border-bar-line text-sm max-xl:text-xs max-lg:flex-1 max-lg:first:border-l-0 lg:w-15 lg:shrink-0 xl:w-18 ${look}`}
      >
        <Icon size={20} className={!off && !open ? tone : undefined} />
        {/* "Not recorded" takes two lines. */}
        <span className="max-w-full leading-4">{label}</span>
      </button>
    </Tooltip>
  );
}

/** Under the key that opened it. On a phone, under the whole bar. */
const PLACE: Record<PanelName, string> = {
  keys: 'lg:right-[112px] xl:right-[128px]',
  transfer: 'lg:right-[232px] xl:right-[272px]',
  recording: 'lg:right-[352px] xl:right-[416px]',
};
function OpenPanel({ name, onClose }: { name: PanelName; onClose: () => void }) {
  const t = useT();
  const { current } = useCallState();
  if (!current) return null;
  const label = {
    keys: t('Keypad', 'Clavier'),
    transfer: t('Transfer', 'Transférer'),
    recording: t('Recording', 'Enregistrement'),
  }[name];
  return (
    <Panel
      label={label}
      onClose={onClose}
      className={`top-full max-lg:inset-x-0 max-lg:max-h-[60dvh] max-lg:overflow-y-auto lg:w-[432px] ${PLACE[name]}`}
    >
      {name === 'keys' && <Keypad />}
      {name === 'transfer' && <TransferPanel onDone={onClose} />}
      {name === 'recording' && <RecordingPanel call={current} onDone={onClose} />}
    </Panel>
  );
}

// ---------------------------------------------------------------- The middle

function Middle() {
  const { mode, current, ringing, here } = useCallState();
  const t = useT();
  const country = useMe().data?.workspace?.country;
  if (mode === 'idle') return <Idle />;
  if (mode === 'ringing') return <Why call={ringing!} />;
  if (mode === 'calling') {
    return (
      current?.number && (
        <Two under={t('Calling from', 'Appel depuis')}>
          {current.number.label} · {formatPhone(current.number.e164, country)}
        </Two>
      )
    );
  }
  if (mode === 'held') {
    return (
      <Two under={t('On hold', 'En attente')}>
        {t('They hear music, and not you.', 'La personne entend une musique, pas vous.')}
      </Two>
    );
  }
  return here ? <Trace /> : null;
}

const Two = ({ under, children }: { under: ReactNode; children: ReactNode }) => (
  <span className="num block min-w-0">
    <span className="block truncate text-sm text-on-bar-soft">{under}</span>
    <span className="block truncate font-semibold">{children}</span>
  </span>
);

function Why({ call }: { call: NonNullable<ReturnType<typeof useCallState>['ringing']> }) {
  const t = useT();
  const now = useNow();
  const reason = useLastReason(call);
  return (
    <Tooltip label={reason || ringText(call, t, now)}>
      <span className="num block min-w-0">
        <span className="hidden truncate font-semibold @3xs:block">{ringText(call, t, now)}</span>
        {/* No room for the sentence: its two facts. */}
        <span aria-hidden className="line-clamp-2 font-semibold leading-tight @3xs:hidden">
          {call.ring.kind === 'queue' && call.number
            ? `${call.number.label}, ${clock(secondsSince(call.startedAt, now))}`
            : ringText(call, t, now)}
        </span>
        <span className="block truncate text-sm text-on-signal-soft">{reason}</span>
      </span>
    </Tooltip>
  );
}

/** Which line we call from, and who is there to take a call. */
function Idle() {
  const t = useT();
  const admin = useCan('admin');
  const known = phone.usePhone((s) => s.known);
  const { line, numbers } = useDialing();
  // Until the server has told us our state, nothing rings here.
  if (!known) return <p className="text-soft">{t('Connecting to the server…', 'Connexion au serveur…')}</p>;
  if (!numbers) return null;
  if (!line) {
    return (
      <p className="min-w-0">
        <span className="block font-semibold">{t('No number yet', 'Pas encore de numéro')}</span>
        {admin && (
          <Link href="/settings/numbers" className="link text-sm">
            {t('Add one', 'En ajouter un')}
          </Link>
        )}
      </p>
    );
  }
  return (
    <>
      <span className="block min-w-0">
        <span aria-hidden className="block text-sm text-soft">
          {t('Call from', 'Appeler depuis')}
        </span>
        <LineSelect className="-ml-1 block h-6 bg-sheet" />
      </span>
      <Colleagues />
    </>
  );
}

/** The number that the other person will see. */
function LineSelect({ className }: { className: string }) {
  const t = useT();
  const { line, numbers = [], home } = useDialing();
  return (
    <select
      aria-label={t('Call from', 'Appeler depuis')}
      value={line?.id}
      onChange={(e) => {
        useDialer.setState({ from: e.target.value });
        localStorage.setItem('opencall:number', e.target.value);
      }}
      className={`num max-w-full truncate rounded-md font-semibold [--focus-offset:0px] ${className}`}
    >
      {numbers.map((n) => (
        <option key={n.id} value={n.id}>
          {n.label} · {formatPhone(n.e164, home)}
        </option>
      ))}
    </select>
  );
}

/** On a phone, only when there is a choice. */
function PocketLine() {
  const t = useT();
  const { numbers = [] } = useDialing();
  if (numbers.length < 2) return null;
  return (
    <span className="mt-1 flex items-center gap-1.5 text-sm">
      <span className="shrink-0 text-soft">{t('Call from', 'Appeler depuis')}</span>
      <LineSelect className="h-11 min-w-0 flex-1 bg-sheet" />
    </span>
  );
}

/** Who else could take a call. Somebody who has gone away is told so first: nothing rings here. */
function Colleagues() {
  const t = useT();
  const me = useMe().data?.member;
  const { data: members = [] } = useMembers();
  const others = members.filter((m) => m.id !== me?.id);
  const named = (presence: MemberPresence) =>
    others.filter((m) => m.presence === presence).map((m) => m.name);
  if (me?.availability === 'away') {
    return (
      <p className="hidden min-w-0 @sm:block">
        <span className="block text-sm text-soft">{t('You are away', 'Vous êtes absent')}</span>
        <span className="block truncate font-semibold text-wait">
          {t('No call rings here', 'Aucun appel ne sonne ici')}
        </span>
      </p>
    );
  }
  if (!others.length) return null;
  const [free, talking] = [named('available'), named('on_call')];
  const who = [
    free.length > 0 && t(`Available: ${free.join(', ')}`, `Disponibles : ${free.join(', ')}`),
    talking.length > 0 && t(`On the phone: ${talking.join(', ')}`, `Au téléphone : ${talking.join(', ')}`),
  ].filter(Boolean);
  return (
    <Tooltip label={who.join('. ') || t('Nobody is available', 'Personne n’est disponible')}>
      <span className="hidden whitespace-nowrap @sm:block">
        <span className="block text-sm text-soft">{t('Colleagues', 'Collègues')}</span>
        <span className="num block h-6 leading-6">
          {t(
            `${free.length} available, ${talking.length} on the phone`,
            `${free.length} ${free.length > 1 ? 'disponibles' : 'disponible'}, ${talking.length} au téléphone`,
          )}
        </span>
      </span>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- Ringing on a small screen

function FullRinging({ call }: { call: NonNullable<ReturnType<typeof useCallState>['ringing']> }) {
  const t = useT();
  const now = useNow();
  const reason = useLastReason(call);
  const { name, detail } = useWho(call);
  const { busy } = useCallState();
  const button =
    'h-16 rounded-md text-lg font-semibold text-white [--focus:var(--on-signal)] [--focus-offset:2px]';
  return (
    // Over the messages of the application too: they would hide Answer.
    <div className="fixed inset-0 z-60 flex flex-col bg-signal px-4 pb-8 pt-6">
      <Logo plain />
      <p className="num mt-10">{ringText(call, t, now)}</p>
      <p className="num mt-1 break-words text-2xl font-semibold">{name}</p>
      <p className="num mt-1 text-lg">{detail}</p>
      {reason && <p className="mt-6 border-t border-on-signal pt-3 text-lg">{reason}</p>}
      <div className="mt-auto grid grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => run(() => phone.decline(call.id))}
          className={`${button} bg-end`}
        >
          {t('Decline', 'Refuser')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => phone.answer(call.id))}
          className={`${button} bg-go`}
        >
          {t('Answer', 'Répondre')}
        </button>
      </div>
    </div>
  );
}
