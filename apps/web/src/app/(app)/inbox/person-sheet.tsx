'use client';
import { type CallDetailView, type CallView, formatPhone } from '@opencall/contracts';
import { ArrowLeft, Check, Phone, RotateCcw, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { type Ref, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { clock, duration, fullDate, outcomeLabel, when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCall, useEarlierCalls, useMe, useMembers } from '@/lib/queries';
import { fillDialer } from '@/phone/dialer';
import { run } from '@/phone/run';
import { useShortcut } from '@/phone/shortcuts';
import * as phone from '@/phone/store';
import { usePhone } from '@/phone/store';
import { Button, Dialog, Empty, Failure, SectionTitle, Select, Skeleton, Tooltip } from '@/ui/kit';
import { ContactForm } from '../contacts/contact-form';
import { useCallAction, useMarkDone } from './actions';
import { EndOfCall } from './end-of-call';
import { Guide } from './guide';
import { KnowledgeSearch } from './knowledge-search';
import { Notes } from './notes';
import { Player } from './player';
import { Tags } from './tags';
import { WhereItStands } from './where-it-stands';

/** One person: where things stand first, then what is said now, then the past. */
export function PersonSheet({ id, onClose }: { id: string; onClose?: () => void }) {
  const t = useT();
  const { data: call, isPending, isError, refetch } = useCall(id);
  const heading = useRef<HTMLHeadingElement>(null);
  const alone = !!onClose;
  const loaded = !!call;
  // Alone on the screen, it has replaced the list: the focus follows.
  useEffect(() => {
    if (alone && loaded) heading.current?.focus();
  }, [alone, loaded]);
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
          <Sheet call={call} heading={heading} />
        ) : isError ? (
          <Failure onRetry={refetch} />
        ) : (
          <Empty title={t('This call no longer exists', 'Cet appel n’existe plus')} />
        )}
      </div>
    </article>
  );
}

function Sheet({ call, heading }: { call: CallDetailView; heading: Ref<HTMLHeadingElement> }) {
  const live = usePhone((s) => s.live.current);
  const me = useMe().data?.member?.id;
  const current = live?.id === call.id ? live : null;
  const earlier = useEarlierCalls(call).data?.filter((c) => c.startedAt < call.startedAt) ?? [];
  const asks =
    !!call.endedAt && call.outcome === 'answered' && !call.why && !call.archivedAt && call.agent?.id === me;
  return (
    <>
      <Header call={call} heading={heading} />
      {asks && <EndOfCall call={call} />}
      <WhereItStands call={call} earlier={earlier} />
      {call.recordings
        .filter((r) => r.status !== 'failed')
        .map((r) => (
          <Player key={r.id} call={call} recording={r} />
        ))}
      {/* What is written during the call on the left, what is looked up on the right. */}
      <div className="mt-6 grid gap-x-10 gap-y-6 @3xl:grid-cols-2">
        <div className="grid content-start gap-6">
          <Notes call={call} />
          {current?.guidePath && <Guide key={call.id} path={current.guidePath} callId={call.id} />}
        </div>
        <div className="grid content-start gap-6">
          <KnowledgeSearch />
          <FollowUp call={call} />
        </div>
      </div>
      <Earlier calls={earlier} />
    </>
  );
}

function Header({ call, heading }: { call: CallDetailView; heading: Ref<HTMLHeadingElement> }) {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  const onCall = usePhone((s) => !!s.live.current);
  const done = useMarkDone();
  const [adding, setAdding] = useState(false);
  const number = formatPhone(call.remote, country);
  const over = !!call.endedAt;
  const toggleDone = () => done.mutate(call);
  useShortcut('E', toggleDone, over && !done.isPending);
  const facts = [
    outcomeLabel(call, t),
    fullDate(call.startedAt, language),
    call.answeredAt
      ? duration(call.talkSec)
      : call.waitSec > 0 && t(`waited ${duration(call.waitSec)}`, `a attendu ${duration(call.waitSec)}`),
    call.number?.label,
    call.agent?.name,
  ].filter(Boolean);
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        <h2 ref={heading} tabIndex={-1} className="num break-words text-xl outline-none">
          {call.contact?.name ?? number}
        </h2>
        <p className="num text-soft">
          {call.contact ? (
            [call.contact.company !== call.contact.name && call.contact.company, number]
              .filter(Boolean)
              .join(', ')
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="link inline-flex items-center gap-1.5 text-ink max-lg:h-11"
            >
              <UserPlus size={16} /> {t('Save as contact', 'Enregistrer le contact')}
            </button>
          )}
        </p>
        {over && (
          <p className="num mt-1">
            {facts.join(', ')}.{' '}
            <Link href={`/calls/${call.id}`} className="link whitespace-nowrap">
              {t('Open the call', 'Ouvrir l’appel')}
            </Link>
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
          <Button
            variant="secondary"
            disabled={onCall || call.doNotCall || !/^\+/.test(call.remote)}
            onClick={() =>
              call.number ? run(() => phone.dial(call.number!.id, call.remote)) : fillDialer(call.remote)
            }
          >
            <Phone size={16} /> {t('Call back', 'Rappeler')}
          </Button>
          <Tooltip
            label={call.archivedAt ? t('Reopen', 'Rouvrir') : t('Mark done', 'Marquer traité')}
            shortcut="E"
          >
            <Button busy={done.isPending} aria-keyshortcuts="E" onClick={toggleDone}>
              {call.archivedAt ? <RotateCcw size={16} /> : <Check size={16} />}
              {call.archivedAt ? t('Reopen', 'Rouvrir') : t('Mark done', 'Marquer traité')}
            </Button>
          </Tooltip>
        </div>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('New contact', 'Nouveau contact')}>
        <ContactForm phone={number} onDone={() => setAdding(false)} />
      </Dialog>
    </header>
  );
}

function FollowUp({ call }: { call: CallDetailView }) {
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
        <span className="self-start pt-1.5 text-soft">{t('Tags', 'Étiquettes')}</span>
        <Tags call={call} onChange={(tagIds) => update.mutate({ tagIds })} />
      </div>
    </section>
  );
}

function Earlier({ calls }: { calls: CallView[] }) {
  const t = useT();
  const { language } = useLanguage();
  if (!calls.length) return null;
  return (
    <section className="mt-8">
      <SectionTitle level="h3" under>
        {t('Earlier calls', 'Échanges précédents')}
      </SectionTitle>
      <ul>
        {calls.map((c) => (
          <li key={c.id} className="border-b border-rule">
            <Link
              href={`/calls/${c.id}`}
              className="num grid min-h-9 grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 hover:bg-well max-lg:min-h-11"
            >
              <time dateTime={c.startedAt} className="text-soft">
                {when(c.startedAt, language)}
              </time>
              <span className="truncate">{c.why ?? outcomeLabel(c, t)}</span>
              <span className="text-soft">{c.talkSec > 0 && clock(c.talkSec)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
