import { formatPhone, type LiveState } from '@opencall/contracts';
import { clock, dayName, outcomeLabel } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { secondsSince, useNow } from '@/lib/now';
import { useEarlierCalls, useMe } from '@/lib/queries';
import { usePhone } from './store';

export type Mode = 'idle' | 'ringing' | 'calling' | 'talking' | 'held';

/** What the bar draws, read from the state that the server pushed. Nothing here is worked out by the browser. */
export function useCallState() {
  const { live, audio, audioCallId, busy, muted } = usePhone();
  const { current } = live;
  const ringing = current ? undefined : live.ringing[0];
  const mode: Mode = current
    ? current.status !== 'in_progress'
      ? 'calling'
      : current.onHold
        ? 'held'
        : 'talking'
    : ringing
      ? 'ringing'
      : 'idle';
  return {
    mode,
    current,
    ringing,
    busy,
    muted,
    audio,
    /** The sound of the call is in this window. */
    here: !!current && audioCallId === current.id,
  };
}

/** Name, then company and number. */
export function useWho(call: Pick<NonNullable<LiveState['current']>, 'contact' | 'remote'>) {
  const t = useT();
  const number = formatPhone(call.remote, useMe().data?.workspace?.country);
  if (!call.contact) return { name: number, detail: t('Not in your contacts', 'Pas dans vos contacts') };
  const { name, company } = call.contact;
  return { name, detail: company && company !== name ? `${company} · ${number}` : number };
}

/** The last thing we know about this person, to read while it rings. */
export function useLastReason(call: LiveState['ringing'][number]) {
  const t = useT();
  const { language } = useLanguage();
  const { data: earlier } = useEarlierCalls(call);
  if (!earlier) return '';
  const known = earlier.find((c) => c.why);
  if (known) return known.why!;
  const [last] = earlier;
  if (!last) return t('First call from this number', 'Premier appel de ce numéro');
  const day = dayName(last.startedAt, language, t);
  return t(
    `Last call ${day}: ${outcomeLabel(last, t).toLowerCase()}`,
    `Dernier appel ${day} : ${outcomeLabel(last, t).toLowerCase()}`,
  );
}

export function useStatus() {
  const t = useT();
  const { mode, current, audio, here, busy } = useCallState();
  const now = useNow(!!current);
  if (!current) return null;
  const text =
    here && audio === 'reconnecting'
      ? t('Reconnecting…', 'Reconnexion…')
      : mode === 'calling'
        ? t('Calling…', 'Appel en cours…')
        : (here && audio === 'connecting') || (!here && busy)
          ? t('Connecting…', 'Connexion…')
          : mode === 'held'
            ? t('On hold', 'En attente')
            : t('In conversation', 'En conversation');
  return {
    text,
    calm: mode === 'talking' && (here ? audio === 'on' : !busy),
    timer: clock(secondsSince(current.answeredAt ?? current.startedAt, now)),
    counting: !!current.answeredAt,
  };
}
