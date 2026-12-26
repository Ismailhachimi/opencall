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
import { clock } from '@/lib/format';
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
/** The same columns in every state: a control has one place, whatever happens. */
const COLUMNS =
  'grid-cols-[72px_240px_120px_minmax(0,1fr)_repeat(5,60px)_112px] xl:grid-cols-[72px_316px_120px_minmax(0,1fr)_repeat(5,72px)_128px]';

/** The phone, on top of every screen. It draws what the server says, and computes nothing. */
export function PhoneBar() {
  const t = useT();
  const desk = useDesk();
  const { mode, ringing, current } = useCallState();
  const root = useRef<HTMLElement>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const inside = useRef(false);
  const keys = useKeys(panel, setPanel);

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
        className={`focus-inset relative ${SURFACE[mode]}`}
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
  const who = ringing && (ringing.contact?.name ?? formatPhone(ringing.remote, country));
  return (
    <p role="alert" className="sr-only">
      {who && t(`${who} is calling.`, `${who} vous appelle.`)}
    </p>
  );
}

function Desk({ keys }: { keys: KeyView[] }) {
  const { mode, ringing, current } = useCallState();
  const call = current ?? ringing;
  return (
    <div className={`grid h-16 ${COLUMNS}`}>
      <span className="grid place-items-center">
        <Logo plain={mode === 'ringing'} />
      </span>
      <div className="flex min-w-0 items-center px-4 xl:pr-6">
        {call ? <Who call={call} dark={!!current} /> : <DialField className="w-full" />}
      </div>
      <GreenSlot />
      <div className="@container flex min-w-0 items-center gap-6 px-5">
        <Middle />
      </div>
      {keys.map((key) => (
        <Key key={key.name} {...key} mode={mode} />
      ))}
      <RedSlot />
    </div>
  );
}

/** Below 1024 px. Ringing fills the screen, a call keeps the top of it. */
function Pocket({ keys }: { keys: KeyView[] }) {
  const { mode, ringing, current } = useCallState();
  if (mode === 'ringing') return <FullRinging call={ringing!} />;
  if (!current) {
    return (
      <div className="flex gap-2 px-4 py-2">
        <DialField className="min-w-0 flex-1" />
        <span className="flex w-24">
          <GreenSlot />
        </span>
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
      <div className="grid h-14 grid-cols-5 border-t border-bar-line">
        {keys.map((key) => (
          <Key key={key.name} {...key} mode={mode} />
        ))}
      </div>
    </>
  );
}

function Who({ call, dark }: { call: Parameters<typeof useWho>[0]; dark: boolean }) {
  const { name, detail } = useWho(call);
  return (
    <Tooltip label={`${name}, ${detail}`}>
      <span className="block min-w-0">
        <span className="num block truncate text-xl font-semibold max-lg:text-lg">{name}</span>
        <span className={`num block truncate text-sm ${dark ? 'text-on-bar-soft' : 'text-on-signal-soft'}`}>
          {detail}
        </span>
      </span>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- The two slots that never move

const SLOT =
  'flex w-full items-center justify-center text-md font-semibold text-white disabled:text-faint max-lg:min-h-11 max-lg:rounded-md lg:h-full';

/** Call, then Answer, then the timer: a second click on Answer cannot hang up. */
function GreenSlot() {
  const t = useT();
  const { mode, ringing, busy } = useCallState();
  const { ready } = useDialing();
  if (mode === 'idle') {
    return (
      <button
        key="call"
        type="submit"
        form={DIAL_FORM}
        disabled={!ready}
        className={`${SLOT} ${ready ? 'bg-go' : 'bg-well'}`}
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
    <span className={`flex min-w-0 flex-col justify-center ${className}`}>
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
  const { mode, ringing, busy } = useCallState();
  const off = mode === 'idle';
  const label = ringing ? t('Decline', 'Refuser') : t('Hang up', 'Raccrocher');
  return (
    <Tooltip label={label} shortcut={off ? undefined : t('Shift X', 'Maj X')}>
      <button
        type="button"
        disabled={off || busy}
        aria-keyshortcuts="Shift+X"
        // The second click of a double click was meant for what was here before.
        onClick={(e) => {
          if (e.detail > 1) return;
          run(() => (ringing ? phone.decline(ringing.id) : phone.hangup()));
        }}
        className={`flex h-full w-full items-center justify-center text-md font-semibold ${
          off ? 'border-l border-rule text-faint' : 'bg-end text-white [--focus:var(--white)]'
        }`}
      >
        {label}
      </button>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- The five keys

interface KeyView {
  name: string;
  label: string;
  /** The whole words, when the key has no room for them. */
  full?: string;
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
  const keys: KeyView[] = [
    {
      name: 'mute',
      label: muted ? t('Muted', 'Coupé') : t('Mute', 'Muet'),
      shortcut: 'M',
      icon: muted ? MicOff : Mic,
      off: !here,
      pressed: muted,
      act: () => run(phone.toggleMute),
    },
    {
      name: 'hold',
      label: held ? t('Resume', 'Reprendre') : t('Hold', 'Attente'),
      shortcut: 'H',
      icon: held ? Play : Pause,
      off: !here || !talking || !!current?.transfer,
      pressed: held,
      act: () => run(() => phone.hold(!current?.onHold)),
    },
    {
      name: 'keys',
      label: t('Keys', 'Clavier'),
      shortcut: 'K',
      icon: Grid3x3,
      off: !here,
      open: panel === 'keys',
      act: toggle('keys'),
    },
    {
      name: 'transfer',
      label: t('Transfer', 'Transférer'),
      shortcut: 'T',
      icon: PhoneForwarded,
      off: !here || !talking || !!current?.transfer,
      open: panel === 'transfer',
      act: toggle('transfer'),
    },
    {
      name: 'recording',
      label: name.short ?? name.full,
      full: name.full,
      shortcut: 'R',
      icon: capture === 'recording' ? CircleDot : capture === 'paused' ? CirclePause : Circle,
      tone: capture === 'recording' ? 'text-bar-rec' : capture === 'paused' ? 'text-signal' : undefined,
      off: !here || !talking || capture === 'none' || capture === 'refused',
      open: panel === 'recording',
      act: toggle('recording'),
    },
  ];
  const act = (at: number) => () => keys[at]!.act();
  const busy = phone.usePhone((s) => s.busy);
  const on = (at: number) => !keys[at]!.off && !busy;
  useShortcut('M', act(0), on(0));
  useShortcut('H', act(1), on(1));
  useShortcut('K', act(2), on(2));
  useShortcut('T', act(3), on(3));
  useShortcut('R', act(4), on(4));
  return keys;
}

function Key({
  label,
  full,
  shortcut,
  icon: Icon,
  tone,
  off,
  pressed,
  open,
  act,
  mode,
}: KeyView & { mode: Mode }) {
  const busy = phone.usePhone((s) => s.busy);
  const line =
    mode === 'idle' ? 'border-rule' : mode === 'ringing' ? 'border-signal-line' : 'border-bar-line';
  const look = off
    ? mode === 'idle'
      ? 'text-faint'
      : mode === 'ringing'
        ? 'text-on-signal-soft'
        : 'text-on-bar-soft'
    : pressed || open
      ? 'bg-on-bar text-on-signal [--focus:var(--on-signal)]'
      : 'bg-bar-key hover:bg-bar-line';
  return (
    <Tooltip label={full ?? label} shortcut={off ? undefined : shortcut}>
      <button
        type="button"
        aria-label={full}
        aria-keyshortcuts={shortcut}
        aria-pressed={pressed}
        aria-expanded={open}
        disabled={off || busy}
        onClick={act}
        className={`flex min-w-0 flex-col items-center justify-center gap-1 border-l text-sm max-xl:text-xs max-lg:first:border-l-0 ${line} ${look}`}
      >
        <Icon size={20} className={!off && !open ? tone : undefined} />
        <span className="whitespace-nowrap">{label}</span>
      </button>
    </Tooltip>
  );
}

/** Under the key that opened it. On a phone, under the whole bar. */
const PLACE: Record<PanelName, string> = {
  keys: 'lg:right-[232px] xl:right-[272px]',
  transfer: 'lg:right-[172px] xl:right-[200px]',
  recording: 'lg:right-[112px] xl:right-[128px]',
};
function OpenPanel({ name, onClose }: { name: PanelName; onClose: () => void }) {
  const t = useT();
  const { current } = useCallState();
  if (!current) return null;
  const label = {
    keys: t('Keys', 'Clavier'),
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
      {name === 'recording' && (
        <RecordingPanel capture={current.capture} noticeGiven={current.noticeGiven} onDone={onClose} />
      )}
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
  const { line, numbers, country } = useDialing();
  const { data: members = [] } = useMembers();
  const count = (presence: MemberPresence) => members.filter((m) => m.presence === presence).length;
  useEffect(() => useDialer.setState({ from: localStorage.getItem('opencall:number') ?? '' }), []);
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
      <label className="block min-w-0">
        <span className="block text-sm text-soft">{t('Call from', 'Appeler depuis')}</span>
        <select
          value={line.id}
          onChange={(e) => {
            useDialer.setState({ from: e.target.value });
            localStorage.setItem('opencall:number', e.target.value);
          }}
          className="num -ml-1 block h-6 max-w-full truncate rounded-md bg-sheet font-semibold [--focus-offset:0px]"
        >
          {numbers.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label} · {formatPhone(n.e164, country)}
            </option>
          ))}
        </select>
      </label>
      <p className="hidden whitespace-nowrap @sm:block">
        <span className="block text-sm text-soft">{t('Team', 'Équipe')}</span>
        <span className="num block h-6 leading-6">
          {t(
            `${count('available')} available, ${count('on_call')} on a call`,
            `${count('available')} ${count('available') > 1 ? 'disponibles' : 'disponible'}, ${count('on_call')} en ligne`,
          )}
        </span>
      </p>
    </>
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
    <div className="fixed inset-0 z-40 flex flex-col bg-signal px-4 pb-8 pt-6">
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
