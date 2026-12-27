'use client';
import type { CallbacksView, CallView, LiveState } from '@opencall/contracts';
import { CirclePlay } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  asksWhy,
  clock,
  dayName,
  daysUntil,
  duration,
  needsAttention,
  outcomeLabel,
  phoneName,
  reasonText,
  waiting,
  when,
} from '@/lib/format';
import { type T, useLanguage, useT } from '@/lib/i18n';
import { secondsSince, useNow } from '@/lib/now';
import { useCan, useMe } from '@/lib/queries';
import { CallSign } from '@/ui/call-sign';
import { Tag } from '@/ui/tag';
import { Found } from '../knowledge/found';
import { useAssign } from './actions';
import { useHasDraft } from './drafts';

/** Beyond two hours of opening time, somebody has waited too long. */
const TOO_LONG = 2 * 3600;

/**
 * The reason before the facts: who, then why, then when. Every row of the list has these places, so that the eye
 * reads down a column.
 */
function Row({
  callId,
  name,
  company,
  who,
  time,
  tone = '',
  sign,
  reason,
  recorded,
  tags,
  current,
  selected,
  onSelect,
  action,
  testId,
}: {
  callId: string;
  name: string;
  company?: string;
  who?: ReactNode;
  time: ReactNode;
  tone?: string;
  /** Who called whom. */
  sign?: Pick<CallView, 'direction' | 'outcome'>;
  reason: ReactNode;
  /** The conversation can be listened to. */
  recorded?: boolean;
  tags?: CallView['tags'];
  /** The call in progress. */
  current?: boolean;
  selected: boolean;
  onSelect: () => void;
  /** A button in the place of the name of the person in charge. */
  action?: { label: string; name: string; busy: boolean; act: () => void };
  testId: string;
}) {
  const t = useT();
  const draft = useHasDraft(callId);
  return (
    <li className="relative border-b border-rule">
      {current && <span aria-hidden className="absolute inset-y-0 left-0 z-10 w-1 bg-signal" />}
      <button
        type="button"
        data-row
        data-testid={testId}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={`grid h-12 w-full grid-cols-[minmax(0,1fr)_auto_72px] sm:grid-cols-[minmax(0,1fr)_auto_108px] items-center gap-x-3 px-4 text-left max-lg:h-14 ${
          selected ? 'bg-select' : 'hover:bg-well'
        }`}
      >
        <span className="num truncate">
          <span className="font-semibold">{name}</span>
          {company && company !== name && <span className="text-soft"> {company}</span>}
        </span>
        <span className={`max-w-28 truncate text-soft ${action ? 'invisible font-semibold' : ''}`}>
          {action ? action.label : who}
        </span>
        <span className={`num whitespace-nowrap text-right ${tone}`}>{time}</span>
        <span className="col-span-3 -mt-1 flex min-w-0 items-center gap-2 text-sm text-soft">
          {sign && <CallSign call={sign} />}
          {recorded && (
            <span
              className="shrink-0 text-them"
              title={t('Recorded: open it to listen', 'Enregistré : ouvrez pour écouter')}
            >
              <CirclePlay size={14} aria-hidden />
              <span className="sr-only">{t('Recorded. ', 'Enregistré. ')}</span>
            </span>
          )}
          <span className="num truncate">
            {draft && (
              <span className="font-semibold text-ink">
                {t('Note not saved. ', 'Note non enregistrée. ')}
              </span>
            )}
            {reason}
          </span>
          {tags?.slice(0, 2).map((tag) => (
            <Tag key={tag.id} {...tag} />
          ))}
        </span>
      </button>
      {action && (
        <button
          type="button"
          disabled={action.busy}
          aria-label={action.name}
          onClick={action.act}
          className="absolute right-[100px] top-0 h-7 font-semibold max-lg:-top-1 max-lg:h-11 sm:right-[136px]"
        >
          <span className="link">{action.label}</span>
        </button>
      )}
    </li>
  );
}

/** What was found by the search; else our note, the words of a voicemail or the summary; else what happened. */
function reasonOf(call: CallView, t: T, me: string | undefined): ReactNode {
  if (call.found) return <Found text={t(`“${call.found}”`, `« ${call.found} »`)} />;
  const message = call.voicemailSec > 0 && duration(call.voicemailSec);
  if (call.why) {
    const why = reasonText(call, t);
    return message && call.whyKind === 'voicemail' ? `${message} ${why}` : why;
  }
  const result = outcomeLabel(call, t);
  const facts = [
    call.talkSec > 0 && duration(call.talkSec),
    message,
    call.outcome === 'missed' &&
      call.waitSec > 0 &&
      t(`waited ${duration(call.waitSec)}`, `a attendu ${duration(call.waitSec)}`),
    call.number?.label,
  ].filter(Boolean);
  return (
    <>
      <span className={needsAttention(call) ? 'text-stop' : ''}>{result}</span>
      {facts.length > 0 && `, ${facts.join(', ')}`}
      {asksWhy(call, me) && `. ${t('Why this call?', 'Pourquoi cet appel ?')}`}
    </>
  );
}

export function CallRow({
  call,
  selected,
  onSelect,
}: {
  call: CallView;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const you = me?.member?.id;
  const hearsAll = useCan('supervisor');
  const person = call.assignee ?? call.agent;
  return (
    <Row
      testId="call-row"
      callId={call.id}
      name={call.contact?.name ?? phoneName(call.remote, me?.workspace?.country, t)}
      company={call.contact?.company}
      who={person && (person.id === you ? t('you', 'vous') : firstName(person.name))}
      time={when(call.startedAt, language)}
      sign={call}
      reason={reasonOf(call, t, you)}
      recorded={call.hasRecording && call.outcome === 'answered' && (hearsAll || call.agent?.id === you)}
      tags={call.tags}
      selected={selected}
      onSelect={onSelect}
    />
  );
}

/** Pinned on top while it lasts. */
export function CurrentRow({
  call,
  selected,
  onSelect,
}: {
  call: NonNullable<LiveState['current']>;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const now = useNow();
  const country = useMe().data?.workspace?.country;
  return (
    <Row
      testId="current-row"
      current
      callId={call.id}
      name={call.contact?.name ?? phoneName(call.remote, country, t)}
      company={call.contact?.company}
      time={call.answeredAt ? clock(secondsSince(call.answeredAt, now)) : ''}
      reason={
        call.status === 'in_progress'
          ? call.onHold
            ? t('On hold', 'En attente')
            : t('On the phone with you', 'Au téléphone avec vous')
          : t('Calling…', 'Appel en cours…')
      }
      selected={selected}
      onSelect={onSelect}
    />
  );
}

/** The request in their words, then what helps to call back. Until somebody wrote or learned something newer. */
function requestText({ request, whyKind }: CallbacksView['people'][number], t: T): ReactNode {
  const note = request?.note;
  if (!note || whyKind !== 'request') return null;
  const { want, when: wish, name } = note;
  return (
    <>
      {[t(`“${want}”`, `« ${want} »`), wish, name].filter(Boolean).join(', ')}
      {name && <span className="text-wait"> {t('(name to check)', '(nom à vérifier)')}</span>}
    </>
  );
}

/** One line per person, however many times they called. */
export function PersonRow({
  person,
  selected,
  onSelect,
}: {
  person: CallbacksView['people'][number];
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const assign = useAssign();
  const you = me?.member;
  const name = person.contact?.name ?? phoneName(person.remote, me?.workspace?.country, t);
  const last = person.tried.at(-1);
  const calls =
    person.attempts > 1 && t(`${person.attempts} calls missed`, `${person.attempts} appels sans réponse`);
  const at = last && when(last.at, language);
  const by = last?.by && firstName(last.by.name);
  // Somebody picked up, too shortly to be sure that it was this person: the length says what happened.
  const talked = last && last.talkSec > 0 && duration(last.talkSec);
  const tried =
    last &&
    (talked
      ? by
        ? t(`${by} had a call of ${talked}, ${at}`, `${by} a eu un appel de ${talked}, ${at}`)
        : t(`call of ${talked}, ${at}`, `appel de ${talked}, ${at}`)
      : by
        ? t(`${by} tried, ${at}`, `${by} a essayé, ${at}`)
        : t(`tried, ${at}`, `rappel tenté, ${at}`));
  const facts = [calls, tried, !calls && !tried && t('Missed', 'Manqué'), person.number?.label].filter(
    Boolean,
  );
  const waited = waiting(person.waitingSec);
  return (
    <Row
      testId="callback-row"
      callId={person.callId}
      name={name}
      company={person.contact?.company}
      who={
        person.assignee &&
        (person.assignee.id === you?.id ? t('you', 'vous') : firstName(person.assignee.name))
      }
      action={
        person.assignee || !you
          ? undefined
          : {
              label: t('Take it', 'Prendre'),
              name: t(`Take it, ${name}`, `Prendre, ${name}`),
              busy: assign.isPending,
              act: () => assign.mutate({ remote: person.remote, assigneeId: you.id }),
            }
      }
      time={
        <span
          title={
            waited
              ? t(`Waiting for ${waited} of opening hours`, `Attend depuis ${waited} d’ouverture`)
              : undefined
          }
        >
          {when(person.since, language)}
        </span>
      }
      tone={person.waitingSec > TOO_LONG ? 'text-stop' : ''}
      sign={{
        direction: 'inbound',
        outcome: person.request || person.whyKind === 'voicemail' ? 'voicemail' : 'missed',
      }}
      reason={
        <>
          {person.doNotCall && (
            <span className="text-stop">
              {t('Asked not to be called. ', 'Ne souhaite pas être appelé. ')}
            </span>
          )}
          {person.request?.danger && (
            <span className="font-semibold text-stop">{t('Danger possible. ', 'Danger possible. ')}</span>
          )}
          {requestText(person, t) ?? reasonText(person, t) ?? facts.join(', ')}
        </>
      }
      selected={selected}
      onSelect={onSelect}
    />
  );
}

export function PromiseRow({
  promise,
  selected,
  onSelect,
}: {
  promise: CallbacksView['promises'][number];
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const { due, agent } = promise;
  const left = due ? daysUntil(due) : 1;
  return (
    <Row
      testId="promise-row"
      callId={promise.callId}
      name={promise.who === promise.remote ? phoneName(promise.who, me?.workspace?.country, t) : promise.who}
      who={agent && (agent.id === me?.member?.id ? t('you', 'vous') : firstName(agent.name))}
      time={due ? dayName(due, language, t) : ''}
      tone={left < 0 ? 'text-stop' : left === 0 ? 'text-wait' : ''}
      reason={promise.text}
      selected={selected}
      onSelect={onSelect}
    />
  );
}

const firstName = (name: string) => name.split(' ')[0]!;
