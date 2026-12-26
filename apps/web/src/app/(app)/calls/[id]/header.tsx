'use client';
import type { CallDetailView } from '@opencall/contracts';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/conversation';
import { useT } from '@/lib/i18n';
import { useMembers } from '@/lib/queries';
import { CallButton } from '@/phone/call-back';
import { useShortcut } from '@/phone/shortcuts';
import { Select } from '@/ui/kit';
import { useMarkDone, useNameOf } from '../../inbox/actions';
import { CallFacts, PersonFacts } from '../../inbox/facts';
import { DoneButton, toCallBack } from '../../inbox/person-sheet';

/** Who, what happened, and what can be done about it. */
export function Header({ call }: { call: CallDetailView }) {
  const t = useT();
  const name = useNameOf();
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
          <h1 className="num break-words text-xl">{name(call)}</h1>
          <PersonFacts call={call} />
          <CallFacts call={call} />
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
  const id = useId();
  const { data: members = [] } = useMembers();
  const done = useMarkDone();
  const assign = useAction('calls', (assigneeId: string | null) =>
    api(`/calls/${call.id}`, { method: 'PATCH', body: { assigneeId } }),
  );
  useShortcut('E', () => done.mutate(call), !done.isPending);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-soft">
        {t('In charge', 'Responsable')}
      </label>
      <span className="w-44 max-sm:flex-1">
        <Select
          id={id}
          value={call.assignee?.id ?? ''}
          onChange={(e) => assign.mutate(e.target.value || null)}
        >
          <option value="">{t('Nobody', 'Personne')}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </span>
      <CallButton
        variant={toCallBack(call) ? 'primary' : 'secondary'}
        to={call.remote}
        from={call.number?.id}
        doNotCall={call.doNotCall}
      />
      <DoneButton call={call} busy={done.isPending} onClick={() => done.mutate(call)} />
    </div>
  );
}
