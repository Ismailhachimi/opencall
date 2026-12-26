'use client';
import { type CallbacksView, type CallView, formatPhone, type LiveState } from '@opencall/contracts';
import type { ReactNode } from 'react';
import { clock, dayName, daysUntil, needsAttention, outcomeLabel, waiting, when } from '@/lib/format';
import { type T, useLanguage, useT } from '@/lib/i18n';
import { secondsSince, useNow } from '@/lib/now';
import { useMe } from '@/lib/queries';
import { Tag } from '@/ui/tag';
import { useAssign } from './actions';

/** Beyond two hours of opening time, somebody has waited too long. */
const TOO_LONG = 2 * 3600;

/**
 * The reason before the facts: who, then why, then when. Every row of the list has these places, so that the eye
 * reads down a column.
 */
function Row({
  name,
  company,
  who,
  time,
  tone = '',
  reason,
  tags,
  current,
  selected,
  onSelect,
  action,
  testId,
}: {
  name: string;
  company?: string;
  who?: ReactNode;
  time: ReactNode;
  tone?: string;
  reason: ReactNode;
  tags?: CallView['tags'];
  /** The call in progress. */
  current?: boolean;
  selected: boolean;
  onSelect: () => void;
  /** A button in the place of the name of the person in charge. */
  action?: { label: string; name: string; busy: boolean; act: () => void };
  testId: string;
}) {
  return (
    <li className="relative border-b border-rule">
      {current && <span aria-hidden className="absolute inset-y-0 left-0 z-10 w-1 bg-signal" />}
      <button
        type="button"
        data-row
        data-testid={testId}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={`grid h-12 w-full grid-cols-[minmax(0,1fr)_auto_72px] items-center gap-x-3 px-4 text-left max-lg:h-14 ${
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
          <span className="num truncate">{reason}</span>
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
          className="absolute right-[100px] top-0 h-7 font-semibold max-lg:-top-1 max-lg:h-11"
        >
          <span className="link">{action.label}</span>
        </button>
      )}
    </li>
  );
}

const quoted = (words: string, t: T) => t(`“${words}”`, `« ${words} »`);

/** Our note, the words of a voicemail, the summary; without any of them, what happened. */
function reasonOf(call: CallView, t: T, mine: boolean): ReactNode {
  if (call.why) {
    return call.outcome === 'voicemail' && !call.noteCount ? quoted(call.why, t) : call.why;
  }
  const result = outcomeLabel(call, t);
  const facts = [
    call.talkSec > 0 && clock(call.talkSec),
    call.outcome === 'missed' &&
      call.waitSec > 0 &&
      t(`waited ${clock(call.waitSec)}`, `a attendu ${clock(call.waitSec)}`),
    call.number?.label,
  ].filter(Boolean);
  return (
    <>
      <span className={needsAttention(call) ? 'text-stop' : ''}>{result}</span>
      {facts.length > 0 && `, ${facts.join(', ')}`}
      {mine && call.outcome === 'answered' && `. ${t('Why this call?', 'Pourquoi cet appel ?')}`}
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
  const person = call.assignee ?? call.agent;
  return (
    <Row
      testId="call-row"
      name={call.contact?.name ?? formatPhone(call.remote, me?.workspace?.country)}
      company={call.contact?.company}
      who={person && (person.id === you ? t('you', 'vous') : firstName(person.name))}
      time={when(call.startedAt, language)}
      reason={reasonOf(call, t, call.agent?.id === you)}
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
      name={call.contact?.name ?? formatPhone(call.remote, country)}
      company={call.contact?.company}
      time={call.answeredAt ? clock(secondsSince(call.answeredAt, now)) : ''}
      reason={
        call.status === 'in_progress'
          ? t('On the phone with you', 'En ligne avec vous')
          : t('Calling…', 'Appel en cours…')
      }
      selected={selected}
      onSelect={onSelect}
    />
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
  const name = person.contact?.name ?? formatPhone(person.remote, me?.workspace?.country);
  const last = person.tried.at(-1);
  const calls =
    person.attempts > 1 && t(`${person.attempts} calls missed`, `${person.attempts} appels sans réponse`);
  const at = last && when(last.at, language);
  const tried =
    last &&
    (last.by
      ? t(`${firstName(last.by.name)} tried at ${at}`, `${firstName(last.by.name)} a essayé, ${at}`)
      : t(`tried at ${at}`, `rappel tenté, ${at}`));
  const facts = [
    calls,
    tried,
    !calls &&
      !tried &&
      t(`Called at ${when(person.since, language)}`, `A appelé, ${when(person.since, language)}`),
    person.number?.label,
  ].filter(Boolean);
  const why = person.why && (person.whyKind === 'voicemail' ? quoted(person.why, t) : person.why);
  return (
    <Row
      testId="callback-row"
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
        <span title={t('Counted in opening hours', 'Compté en heures d’ouverture')}>
          {waiting(person.waitingSec)}
        </span>
      }
      tone={person.waitingSec > TOO_LONG ? 'text-stop' : ''}
      reason={
        <>
          {person.doNotCall && (
            <span className="text-stop">
              {t('Asked not to be called. ', 'Ne souhaite pas être appelé. ')}
            </span>
          )}
          {why ?? facts.join(', ')}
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
      name={promise.who.startsWith('+') ? formatPhone(promise.who, me?.workspace?.country) : promise.who}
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
