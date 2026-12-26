'use client';
import type { CallDetailView } from '@opencall/contracts';
import { ArrowLeft, Check, Phone, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAction } from '@/lib/conversation';
import { duration, fullDate, isWithheld, outcomeLabel, phoneName, phonePlace } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe, useMembers } from '@/lib/queries';
import { fillDialer } from '@/phone/dialer';
import { run } from '@/phone/run';
import { useShortcut } from '@/phone/shortcuts';
import * as phone from '@/phone/store';
import { usePhone } from '@/phone/store';
import { Button, Select, Tooltip } from '@/ui/kit';
import { useMarkDone } from '../../inbox/actions';

/** Who, the facts in one sentence, and what can be done about it. */
export function Header({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  const number = phoneName(call.remote, country, t);
  const { company, name = number } = call.contact ?? {};
  const facts = [
    call.contact && number,
    phonePlace(call.remote, language),
    outcomeLabel(call, t),
    fullDate(call.startedAt, language),
    !call.endedAt
      ? null
      : call.answeredAt
        ? duration(call.talkSec)
        : call.waitSec > 0 && t(`waited ${duration(call.waitSec)}`, `a attendu ${duration(call.waitSec)}`),
    call.number?.label,
    call.agent && t(`taken by ${call.agent.name}`, `pris par ${call.agent.name}`),
  ].filter(Boolean);
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-rule px-6 py-3 max-lg:px-4">
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-2">
        <Link
          href={`/inbox?call=${call.id}`}
          aria-label={t('Back to the calls', 'Revenir aux appels')}
          className="-ml-2 grid size-8 shrink-0 place-items-center rounded-md hover:bg-well max-lg:size-11"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="min-w-0 max-lg:pt-2">
          <h1 className="num break-words text-xl">
            {name}
            {company && company !== name && <span className="font-normal text-soft"> {company}</span>}
          </h1>
          <p className="num break-words text-soft">{facts.join(', ')}</p>
          {call.doNotCall && (
            <p className="mt-1 text-stop">
              {t('This person asked not to be called.', 'Cette personne ne souhaite pas être appelée.')}
            </p>
          )}
        </div>
      </div>
      {call.endedAt && <Actions call={call} />}
    </header>
  );
}

function Actions({ call }: { call: CallDetailView }) {
  const t = useT();
  const { data: members = [] } = useMembers();
  const onCall = usePhone((s) => !!s.live.current);
  const done = useMarkDone();
  const assign = useAction('calls', (assigneeId: string | null) =>
    api(`/calls/${call.id}`, { method: 'PATCH', body: { assigneeId } }),
  );
  useShortcut('E', () => done.mutate(call), !done.isPending);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-48 max-sm:w-full">
        <Select
          aria-label={t('Person in charge', 'Responsable')}
          value={call.assignee?.id ?? ''}
          onChange={(e) => assign.mutate(e.target.value || null)}
        >
          <option value="">{t('Nobody in charge', 'Sans responsable')}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </span>
      <Button
        variant="secondary"
        disabled={onCall || call.doNotCall || isWithheld(call.remote) || !call.remote.startsWith('+')}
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
        <Button busy={done.isPending} aria-keyshortcuts="E" onClick={() => done.mutate(call)}>
          {call.archivedAt ? <RotateCcw size={16} /> : <Check size={16} />}
          {call.archivedAt ? t('Reopen', 'Rouvrir') : t('Mark done', 'Marquer traité')}
        </Button>
      </Tooltip>
    </div>
  );
}
