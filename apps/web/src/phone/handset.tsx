'use client';
import { formatPhone, type LiveState } from '@opencall/contracts';
import {
  Delete,
  Grid3x3,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneForwarded,
  PhoneIncoming,
  PhoneOff,
  Play,
  X,
} from 'lucide-react';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMe, useMembers, useNumbers } from '@/lib/queries';
import { toast } from '@/ui/toast';
import { keyTone } from './ringer';
import * as phone from './store';
import { usePhone } from './store';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const LETTERS: Record<string, string> = {
  '2': 'ABC',
  '3': 'DEF',
  '4': 'GHI',
  '5': 'JKL',
  '6': 'MNO',
  '7': 'PQRS',
  '8': 'TUV',
  '9': 'WXYZ',
  '0': '+',
};

/** Runs a phone action, and says what went wrong unless the handset already shows it. */
export function run(action: () => Promise<unknown>) {
  action().catch((error) => {
    if (!(error instanceof phone.MicFailure)) toast(error.message, 'error');
  });
}

/** The black telephone on the right of every screen. */
export function Handset({ onClose }: { onClose?: () => void }) {
  const { live, online } = usePhone();
  const t = useT();
  return (
    <aside
      aria-label={t('Phone', 'Téléphone')}
      className="handset flex h-full w-full flex-col overflow-y-auto bg-set text-on-set"
    >
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Close the phone', 'Fermer le téléphone')}
          className="absolute right-2 top-2 z-10 grid size-10 place-items-center lg:hidden"
        >
          <X size={20} />
        </button>
      )}
      {!online && (
        <p className="bg-set-3 px-5 py-2 text-sm">
          {t('Connecting to the server…', 'Connexion au serveur…')}
        </p>
      )}
      <MicProblem />
      {live.ringing.map((call) => (
        <Incoming key={call.id} call={call} blocked={!!live.current} />
      ))}
      {live.current ? <Current call={live.current} /> : live.ringing.length === 0 && <Dialer />}
    </aside>
  );
}

function MicProblem() {
  const error = usePhone((s) => s.micError);
  const t = useT();
  if (!error) return null;
  return (
    <p role="alert" className="bg-end px-5 py-3 text-sm font-medium text-white">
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
    </p>
  );
}

const Round = ({ tone, className = '', ...props }: ComponentProps<'button'> & { tone: 'go' | 'end' }) => (
  <button
    type="button"
    {...props}
    className={`flex h-13 flex-1 items-center justify-center gap-2.5 rounded-md text-lg font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-40 ${tone === 'go' ? 'bg-[#0b7f45]' : 'bg-end'} ${className}`}
  />
);

function Incoming({ call, blocked }: { call: LiveState['ringing'][number]; blocked: boolean }) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const busy = usePhone((s) => s.busy);
  return (
    <section aria-live="assertive" data-testid="incoming" className="bg-cover px-5 pb-5 pt-6 text-on-cover">
      <p className="flex items-center gap-2 font-semibold">
        <PhoneIncoming size={17} className="animate-ring" />
        {call.ring.kind === 'transfer'
          ? t(`${call.ring.from} transfers a call`, `${call.ring.from} vous transfère un appel`)
          : call.ring.kind === 'transfer_return'
            ? t('Transfer not answered', 'Transfert sans réponse')
            : (call.number?.label ?? t('Incoming call', 'Appel entrant'))}
      </p>
      <p className="wide mt-3 break-words text-3xl font-bold leading-tight">
        {call.contact?.name ?? formatPhone(call.remote, country)}
      </p>
      {call.contact && (
        <p className="num mt-1 text-lg">
          {formatPhone(call.remote, country)}
          {call.contact.company && ` · ${call.contact.company}`}
        </p>
      )}
      <div className="mt-5 flex gap-2">
        <Round
          tone="go"
          disabled={blocked || busy}
          title={blocked ? t('Finish your current call first', 'Terminez d’abord votre appel') : undefined}
          onClick={() => run(() => phone.answer(call.id))}
        >
          <Phone size={19} />
          {t('Answer', 'Répondre')}
        </Round>
        <button
          type="button"
          onClick={() => run(() => phone.decline(call.id))}
          className="h-13 rounded-md border-2 border-on-cover px-4 font-bold hover:bg-cover-deep"
        >
          {t('Decline', 'Refuser')}
        </button>
      </div>
    </section>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const Tool = ({
  on,
  icon,
  children,
  ...props
}: ComponentProps<'button'> & { on?: boolean; icon: ReactNode }) => (
  <button
    type="button"
    aria-pressed={on}
    {...props}
    className={`grid justify-items-center gap-1.5 rounded-md px-1 py-3 text-sm font-medium transition-colors disabled:opacity-40 ${on ? 'bg-cover text-on-cover' : 'bg-set-2 hover:bg-set-3'}`}
  >
    {icon}
    {children}
  </button>
);

function Current({ call }: { call: NonNullable<LiveState['current']> }) {
  const t = useT();
  const { audio, audioCallId, muted, busy } = usePhone();
  const { data: me } = useMe();
  const country = me?.workspace?.country;
  const now = useNow(!!call.answeredAt);
  const [panel, setPanel] = useState<'keys' | 'transfer' | null>(null);
  const { transfer } = call;
  const consulted = transfer?.to.id === me?.member?.id;
  const here = audioCallId === call.id;
  const talking = call.status === 'in_progress';

  const status = !here
    ? t('On this call in another window', 'En ligne dans une autre fenêtre')
    : audio === 'reconnecting'
      ? t('Network lost, reconnecting…', 'Réseau perdu, reconnexion…')
      : audio === 'connecting'
        ? t('Connecting…', 'Connexion…')
        : !talking
          ? t('Calling…', 'Appel en cours…')
          : call.onHold
            ? t('On hold', 'En attente')
            : t('In conversation', 'En conversation');

  return (
    <section data-testid="current-call" className="flex flex-1 flex-col px-5 pb-5 pt-6">
      <p className="flex items-center justify-between font-semibold text-on-set-soft">
        <span
          data-testid="call-status"
          className={talking && here && !call.onHold ? 'text-[#5fd99b]' : 'text-cover'}
        >
          {status}
        </span>
        <span>{call.number?.label}</span>
      </p>
      <p className="wide mt-3 break-words text-3xl font-bold leading-tight">
        {call.contact?.name ?? formatPhone(call.remote, country)}
      </p>
      {call.contact && (
        <p className="num mt-1 text-lg text-on-set-soft">{formatPhone(call.remote, country)}</p>
      )}
      <p className="num mt-4 text-5xl font-semibold" data-testid="call-timer">
        {call.answeredAt ? clock((now - Date.parse(call.answeredAt)) / 1000) : '–:––'}
      </p>

      {!here ? (
        <div className="mt-8 flex gap-2">
          <Round tone="go" disabled={busy} onClick={() => run(phone.takeOver)}>
            {t('Bring it here', 'La prendre ici')}
          </Round>
        </div>
      ) : (
        <>
          {transfer && (
            <div className="mt-6 grid gap-3 rounded-md bg-set-2 p-4">
              <p className="font-semibold">
                {consulted
                  ? t(
                      `${transfer.from.name} wants to hand you this call`,
                      `${transfer.from.name} veut vous passer cet appel`,
                    )
                  : transfer.status === 'pending'
                    ? t(`Ringing ${transfer.to.name}…`, `${transfer.to.name} : ça sonne…`)
                    : t(`You are talking to ${transfer.to.name}`, `Vous parlez à ${transfer.to.name}`)}
              </p>
              <p className="text-sm text-on-set-soft">
                {t(
                  'The caller hears music and cannot hear you.',
                  'L’appelant écoute la musique et ne vous entend pas.',
                )}
              </p>
              <div className="flex gap-2">
                {transfer.status === 'accepted' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => phone.finishTransfer('complete'))}
                    className="h-10 flex-1 rounded-md bg-cover font-bold text-on-cover hover:bg-cover-deep"
                  >
                    {consulted ? t('Take the call', 'Prendre l’appel') : t('Hand over', 'Passer l’appel')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => phone.finishTransfer('cancel'))}
                  className="h-10 flex-1 rounded-md border border-on-set-soft font-bold hover:bg-set-3"
                >
                  {t('Cancel', 'Annuler')}
                </button>
              </div>
            </div>
          )}
          <div className="mt-6 grid grid-cols-4 gap-2">
            <Tool
              on={muted}
              onClick={() => run(phone.toggleMute)}
              icon={muted ? <MicOff size={20} /> : <Mic size={20} />}
            >
              {muted ? t('Muted', 'Coupé') : t('Mute', 'Muet')}
            </Tool>
            <Tool
              on={call.onHold && !transfer}
              disabled={!talking || !!transfer || busy}
              onClick={() => run(() => phone.hold(!call.onHold))}
              icon={call.onHold ? <Play size={20} /> : <Pause size={20} />}
            >
              {call.onHold ? t('Resume', 'Reprendre') : t('Hold', 'Attente')}
            </Tool>
            <Tool
              on={panel === 'keys'}
              onClick={() => setPanel(panel === 'keys' ? null : 'keys')}
              icon={<Grid3x3 size={20} />}
            >
              {t('Keys', 'Clavier')}
            </Tool>
            <Tool
              on={panel === 'transfer'}
              disabled={!talking || !!transfer}
              onClick={() => setPanel(panel === 'transfer' ? null : 'transfer')}
              icon={<PhoneForwarded size={20} />}
            >
              {t('Transfer', 'Transfert')}
            </Tool>
          </div>
          {panel === 'keys' && (
            <div className="mt-4">
              <Keypad onKey={(key) => run(() => phone.sendDigit(key))} />
            </div>
          )}
          {panel === 'transfer' && !transfer && <TransferList onDone={() => setPanel(null)} />}
        </>
      )}
      <div className="mt-auto flex pt-6">
        <Round tone="end" disabled={busy} onClick={() => run(phone.hangup)}>
          <PhoneOff size={20} />
          {t('Hang up', 'Raccrocher')}
        </Round>
      </div>
    </section>
  );
}

function TransferList({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { data: me } = useMe();
  const { data: members = [] } = useMembers();
  const others = members.filter((m) => m.id !== me?.member?.id);
  const go = async (id: string, mode: 'warm' | 'blind') => {
    await phone.transfer(id, mode);
    onDone();
  };
  if (!others.length) {
    return (
      <p className="mt-4 text-on-set-soft">
        {t('Nobody else in your organization yet.', 'Personne d’autre dans votre organisation.')}
      </p>
    );
  }
  return (
    <ul className="mt-4 grid gap-1">
      {others.map((m) => {
        const free = m.presence === 'available' || m.presence === 'away';
        return (
          <li key={m.id} className="rounded-md bg-set-2 p-3">
            <p className="flex items-baseline justify-between gap-2">
              <span className="truncate font-semibold">{m.name}</span>
              <span className="text-sm text-on-set-soft">
                {
                  {
                    available: t('Available', 'Disponible'),
                    away: t('Away', 'Absent'),
                    on_call: t('On a call', 'En ligne'),
                    offline: t('Offline', 'Hors ligne'),
                  }[m.presence]
                }
              </span>
            </p>
            {free && (
              <div className="mt-2 flex gap-2 text-sm font-semibold">
                <button
                  type="button"
                  onClick={() => run(() => go(m.id, 'warm'))}
                  className="h-9 flex-1 rounded-md bg-cover text-on-cover hover:bg-cover-deep"
                >
                  {t('Talk first', 'Parler d’abord')}
                </button>
                <button
                  type="button"
                  onClick={() => run(() => go(m.id, 'blind'))}
                  className="h-9 flex-1 rounded-md border border-on-set-soft hover:bg-set-3"
                >
                  {t('Send now', 'Envoyer')}
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Keypad({ onKey }: { onKey: (key: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => {
            keyTone(key);
            onKey(key);
          }}
          className="grid h-14 place-content-center rounded-md bg-set-2 text-center hover:bg-set-3 active:bg-cover active:text-on-cover"
        >
          <span className="block text-2xl font-semibold leading-none">{key}</span>
          {LETTERS[key] && (
            <span className="mt-1 block text-[11px] leading-none opacity-70">{LETTERS[key]}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Lets any screen put a number on the dialer. */
let fill: (value: string) => void = () => {};
export const fillDialer = (value: string) => fill(value);

function Dialer() {
  const t = useT();
  const { data: numbers } = useNumbers();
  const { data: me } = useMe();
  const busy = usePhone((s) => s.busy);
  const [to, setTo] = useState('');
  const [from, setFrom] = useState('');
  useEffect(() => {
    fill = setTo;
    setFrom(localStorage.getItem('opencall:number') ?? '');
    return () => {
      fill = () => {};
    };
  }, []);
  const number = numbers?.find((n) => n.id === from) ?? numbers?.[0];
  const country = me?.workspace?.country;

  if (numbers && !numbers.length) {
    return (
      <div className="px-5 pt-10">
        <p className="wide text-xl font-bold">{t('No number yet', 'Pas encore de numéro')}</p>
        <p className="mt-2 text-on-set-soft">
          {t(
            'Once a number is connected, you place and receive calls from here.',
            'Dès qu’un numéro est connecté, vous appelez et répondez d’ici.',
          )}
        </p>
      </div>
    );
  }
  return (
    <form
      className="flex flex-1 flex-col px-5 pb-5 pt-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (to && number) run(() => phone.dial(number.id, to));
      }}
    >
      <label className="text-sm text-on-set-soft" htmlFor="from">
        {t('Call from', 'Appeler depuis')}
      </label>
      <select
        id="from"
        value={number?.id ?? ''}
        onChange={(e) => setFrom(e.target.value)}
        className="-ml-1 mt-0.5 h-9 max-w-full rounded-md bg-set pr-6 font-semibold"
      >
        {numbers?.map((n) => (
          <option key={n.id} value={n.id}>
            {n.label} · {formatPhone(n.e164, country)}
          </option>
        ))}
      </select>
      <div className="mt-6 flex items-center border-b-2 border-set-3 focus-within:border-cover">
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          type="tel"
          autoComplete="off"
          aria-label={t('Number to call', 'Numéro à appeler')}
          placeholder={t('Number', 'Numéro')}
          className="num h-14 w-full min-w-0 bg-transparent text-3xl font-semibold outline-none placeholder:text-on-set-soft/60"
        />
        {to && (
          <button
            type="button"
            onClick={() => setTo(to.slice(0, -1))}
            aria-label={t('Delete last digit', 'Effacer le dernier chiffre')}
            className="grid size-10 place-items-center text-on-set-soft hover:text-on-set"
          >
            <Delete size={20} />
          </button>
        )}
      </div>
      <div className="mt-6">
        <Keypad onKey={(key) => setTo((v) => v + key)} />
      </div>
      <div className="flex pt-3">
        <Round tone="go" type="submit" disabled={!to || !number || busy}>
          <Phone size={20} />
          {t('Call', 'Appeler')}
        </Round>
      </div>
    </form>
  );
}
