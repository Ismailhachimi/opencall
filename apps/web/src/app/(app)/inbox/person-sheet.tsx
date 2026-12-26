'use client';
import type { CallDetailView, CallView } from '@opencall/contracts';
import { ArrowLeft, Check, RotateCcw, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { type Ref, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import {
  asksWhy,
  dayName,
  duration,
  isWithheld,
  needsAttention,
  outcomeLabel,
  phoneName,
  reasonText,
  when,
} from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCall, useMe, useMembers, useOtherCalls } from '@/lib/queries';
import { CallButton } from '@/phone/call-back';
import { useShortcut } from '@/phone/shortcuts';
import { usePhone } from '@/phone/store';
import { CallSign } from '@/ui/call-sign';
import { Button, Dialog, Empty, Failure, SectionTitle, Select, Skeleton, Tooltip } from '@/ui/kit';
import { ContactForm } from '../contacts/contact-form';
import { useCallAction, useMarkDone, usePlanCallBack } from './actions';
import { DayInput, EndOfCall, nextWorkingDay } from './end-of-call';
import { CallFacts, PersonFacts } from './facts';
import { Guide } from './guide';
import { KnowledgeSearch } from './knowledge-search';
import { MessageCard } from './message-card';
import { Notes } from './notes';
import { Players } from './player';
import { CallRequest } from './request';
import { Tags } from './tags';
import { WhereItStands } from './where-it-stands';

export interface Queue {
  /** The call to open once this one is done, if there is one. */
  next: () => string | undefined;
  onNext: (id: string) => void;
}

/** One person: where things stand first, then what is said now, then the rest. */
export function PersonSheet({
  id,
  onClose,
  focus,
  ...queue
}: { id: string; onClose?: () => void /** Move the focus here. */; focus: boolean } & Queue) {
  const t = useT();
  const { data: call, isPending, isError, refetch } = useCall(id);
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = !!call;
  useEffect(() => {
    if (focus && loaded) heading.current?.focus();
  }, [focus, loaded]);
  return (
    <article className="@container min-h-0 overflow-y-auto">
      <div className="max-w-[1120px] px-6 py-5 max-lg:px-4">
        {onClose && (
          <button type="button" onClick={onClose} className="link mb-3 flex items-center gap-1.5 max-lg:h-11">
            <ArrowLeft size={16} /> {t('Calls', 'Appels')}
          </button>
        )}
        {isPending ? (
          <Skeleton rows={6} className="py-2" />
        ) : call ? (
          <Sheet call={call} heading={heading} {...queue} />
        ) : isError ? (
          <Failure onRetry={refetch} />
        ) : (
          <Empty title={t('This call no longer exists', 'Cet appel n’existe plus')} />
        )}
      </div>
    </article>
  );
}

function Sheet({
  call,
  heading,
  ...queue
}: { call: CallDetailView; heading: Ref<HTMLHeadingElement> } & Queue) {
  const live = usePhone((s) => s.live.current);
  const me = useMe().data?.member?.id;
  const current = live?.id === call.id ? live : null;
  const others = useOtherCalls(call).data ?? [];
  const asks = asksWhy(call, me);
  return (
    <>
      <Header call={call} asks={asks} heading={heading} {...queue} />
      {asks && <EndOfCall call={call} {...queue} />}
      <CallRequest call={call} />
      <WhereItStands call={call} others={others} />
      {call.endedAt && <MessageCard call={call} />}
      {/* Not during the call: each hold ends a recording, and the notes would move under the fingers. */}
      {call.endedAt && <Players call={call} />}
      {/* What is written during the call on the left, what is looked up on the right. */}
      <div className="mt-6 grid gap-x-10 gap-y-6 @3xl:grid-cols-2">
        <div className="grid content-start gap-6">
          <Notes call={call} later={asks} />
          {current?.guidePath && <Guide key={call.id} path={current.guidePath} callId={call.id} />}
        </div>
        <div className="grid content-start gap-6">
          <KnowledgeSearch />
          <FollowUp call={call} asks={asks} />
        </div>
      </div>
      <Others calls={others} />
    </>
  );
}

function Header({
  call,
  asks,
  heading,
  next,
  onNext,
}: { call: CallDetailView; asks: boolean; heading: Ref<HTMLHeadingElement> } & Queue) {
  const t = useT();
  const { data: me } = useMe();
  const done = useMarkDone();
  const [adding, setAdding] = useState(false);
  const number = phoneName(call.remote, me?.workspace?.country, t);
  const over = !!call.endedAt;
  const toggleDone = () => {
    // Asked now: the list has changed when the answer comes.
    const following = call.archivedAt ? undefined : next();
    done.mutate(call, { onSuccess: () => following && onNext(following) });
  };
  // While the sheet asks why the person called, the answer files the call.
  useShortcut('E', toggleDone, over && !asks && !done.isPending);
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        <h2 ref={heading} tabIndex={-1} className="num break-words text-xl outline-none">
          {call.contact?.name ?? number}
        </h2>
        <PersonFacts call={call}>
          {!call.contact && !isWithheld(call.remote) && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="link inline-flex items-center gap-1.5 text-ink max-lg:h-11"
            >
              <UserPlus size={16} /> {t('Save as contact', 'Enregistrer le contact')}
            </button>
          )}
        </PersonFacts>
        {over && (
          <CallFacts call={call}>
            <Link href={`/calls/${call.id}`} className="link ml-2 whitespace-nowrap text-ink">
              {t('Open the call', 'Ouvrir l’appel')}
            </Link>
          </CallFacts>
        )}
        {!over && call.agent && call.agent.id !== me?.member?.id && (
          <p className="mt-1">
            {t(`On the phone with ${call.agent.name}.`, `Au téléphone avec ${call.agent.name}.`)}
          </p>
        )}
        {call.doNotCall && (
          <p className="mt-1 text-stop">
            {t('This person asked not to be called.', 'Cette personne ne souhaite pas être appelée.')}
          </p>
        )}
      </div>
      {over && (
        <div className="flex gap-2">
          <CallButton
            variant={toCallBack(call) ? 'primary' : 'secondary'}
            to={call.remote}
            from={call.number?.id}
            doNotCall={call.doNotCall}
          />
          {!asks && <DoneButton call={call} busy={done.isPending} onClick={toggleDone} />}
        </div>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('New contact', 'Nouveau contact')}>
        <ContactForm phone={number} onDone={() => setAdding(false)} />
      </Dialog>
    </header>
  );
}

/** Somebody waits: calling comes before filing. */
export const toCallBack = (call: CallView) => needsAttention(call) && !call.archivedAt;

/** Going back is never the thing to do next. */
export function DoneButton({ call, busy, onClick }: { call: CallView; busy: boolean; onClick: () => void }) {
  const t = useT();
  const label = call.archivedAt ? t('Reopen', 'Rouvrir') : t('Mark done', 'Marquer traité');
  return (
    <Tooltip label={label} shortcut="E">
      <Button
        variant={call.archivedAt || toCallBack(call) ? 'secondary' : 'primary'}
        busy={busy}
        aria-keyshortcuts="E"
        onClick={onClick}
      >
        {call.archivedAt ? <RotateCcw size={16} /> : <Check size={16} />}
        {label}
      </Button>
    </Tooltip>
  );
}

function FollowUp({ call, asks }: { call: CallDetailView; asks: boolean }) {
  const t = useT();
  const { data: members = [] } = useMembers();
  const update = useCallAction((body: { assigneeId?: string | null; tagIds?: string[] }) =>
    api(`/calls/${call.id}`, { method: 'PATCH', body }),
  );
  return (
    <section>
      <SectionTitle level="h3">{t('Follow-up', 'Suivi')}</SectionTitle>
      <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2">
        <span className="text-soft">{t('In charge', 'Responsable')}</span>
        <Select
          aria-label={t('Person in charge', 'Responsable')}
          value={call.assignee?.id ?? ''}
          onChange={(e) => update.mutate({ assigneeId: e.target.value || null })}
          className="max-w-64"
        >
          <option value="">{t('Nobody', 'Personne')}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
        {/* The question at the top of the sheet asks it already. */}
        {call.endedAt && !asks && !isWithheld(call.remote) && (
          <>
            <span className="text-soft">{t('Call back on', 'Rappeler le')}</span>
            <CallBackDay call={call} />
          </>
        )}
        <span className="self-start pt-1.5 text-soft">{t('Tags', 'Étiquettes')}</span>
        <Tags call={call} onChange={(tagIds) => update.mutate({ tagIds })} />
      </div>
    </section>
  );
}

/** Any call can end with "call me on Tuesday", and somebody we missed can wait for a better day. */
function CallBackDay({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  const plan = usePlanCallBack(call);
  const [day, setDay] = useState<string | null>(null);
  const step = call.insight?.nextStep;
  const due = step && !step.doneAt ? step.due : null;
  if (day === null)
    return (
      <span>
        {due && <span className="num mr-3 font-semibold">{dayName(due, language, t)}</span>}
        <button type="button" className="link max-lg:h-11" onClick={() => setDay(due ?? nextWorkingDay())}>
          {due ? t('Change the day', 'Changer le jour') : t('Choose a day', 'Choisir un jour')}
        </button>
      </span>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        plan.mutate(day, { onSuccess: () => setDay(null) });
      }}
    >
      <DayInput value={day} onChange={setDay} />
      <Button type="submit" busy={plan.isPending}>
        {t('Keep this day', 'Noter ce jour')}
      </Button>
      <Button variant="ghost" onClick={() => setDay(null)}>
        {t('Cancel', 'Annuler')}
      </Button>
    </form>
  );
}

/** With the same person, before and after this one. */
function Others({ calls }: { calls: CallView[] }) {
  const t = useT();
  const { language } = useLanguage();
  if (!calls.length) return null;
  return (
    <section className="mt-8">
      <SectionTitle level="h3" under>
        {t('Other calls', 'Autres appels')}
      </SectionTitle>
      <ul>
        {calls.map((c) => (
          <li key={c.id} className="border-b border-rule">
            <Link
              href={`/calls/${c.id}`}
              className="num grid min-h-9 grid-cols-[72px_14px_minmax(0,1fr)_auto] items-center gap-3 hover:bg-well max-lg:min-h-11"
            >
              <time dateTime={c.startedAt} className="text-soft">
                {when(c.startedAt, language)}
              </time>
              <CallSign call={c} />
              <span className="truncate">{reasonText(c, t) ?? outcomeLabel(c, t)}</span>
              <span className="text-soft">{c.talkSec > 0 && duration(c.talkSec)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
