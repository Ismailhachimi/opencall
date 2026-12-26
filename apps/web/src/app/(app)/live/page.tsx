'use client';
import { type CallView, formatPhone } from '@opencall/contracts';
import { ArrowDownLeft, ArrowUpRight, Headphones, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useActiveCalls, useCan, useMe, useMembers } from '@/lib/queries';
import { run } from '@/phone/handset';
import * as phone from '@/phone/store';
import { usePhone } from '@/phone/store';
import { Button, Empty, Loading, PageHeader, PresenceDot } from '@/ui/kit';

/** What is happening right now: calls on the left, people on the right. */
export default function LivePage() {
  const t = useT();
  const { data: calls, isPending } = useActiveCalls();
  const { data: members = [] } = useMembers();
  const order = { on_call: 0, available: 1, away: 2, offline: 3 };
  const people = [...members].sort((a, b) => order[a.presence] - order[b.presence]);
  const label = {
    available: t('Available', 'Disponible'),
    away: t('Away', 'Absent'),
    on_call: t('On a call', 'En ligne'),
    offline: t('Offline', 'Hors ligne'),
  };
  return (
    <>
      <PageHeader title={t('Live', 'En direct')} />
      <div className="grid gap-x-10 gap-y-8 px-6 py-6 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <section>
          <h2 className="mb-3 text-lg">{t('Calls in progress', 'Appels en cours')}</h2>
          {isPending ? (
            <Loading />
          ) : calls?.length ? (
            <ul className="border-t border-rule">
              {calls.map((call) => (
                <LiveCall key={call.id} call={call} />
              ))}
            </ul>
          ) : (
            <div className="-mx-6 border-y border-rule">
              <Empty title={t('All quiet', 'Tout est calme')}>
                {t(
                  'Calls appear here the moment they start.',
                  'Les appels apparaissent ici dès qu’ils commencent.',
                )}
              </Empty>
            </div>
          )}
        </section>
        <section>
          <h2 className="mb-3 text-lg">{t('Team', 'Équipe')}</h2>
          <ul className="border-t border-rule">
            {people.map((m) => (
              <li key={m.id} className="flex items-center gap-2.5 border-b border-rule py-2.5">
                <PresenceDot presence={m.presence} />
                <span className="truncate font-semibold">{m.name}</span>
                <span className="ml-auto whitespace-nowrap text-sm text-soft">{label[m.presence]}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

function LiveCall({ call }: { call: CallView }) {
  const t = useT();
  const { data: me } = useMe();
  const supervisor = useCan('supervisor');
  const listening = usePhone((s) => s.listening === call.id);
  const onCall = usePhone((s) => !!s.live.current);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const since = Date.parse(call.answeredAt ?? call.startedAt);
  const waiting = call.status === 'ringing' && call.direction === 'inbound';
  const Icon = call.direction === 'inbound' ? ArrowDownLeft : ArrowUpRight;
  const canListen = supervisor && call.status === 'in_progress' && call.agent?.id !== me?.member?.id;
  return (
    <li className={`flex items-center gap-4 border-b border-rule px-3 py-3 ${waiting ? 'bg-wait-tint' : ''}`}>
      <Icon size={19} className="shrink-0 text-soft" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          {call.contact?.name ?? formatPhone(call.remote, me?.workspace?.country)}
        </span>
        <span className="block truncate text-sm text-soft">
          {call.status === 'voicemail'
            ? t('Leaving a message', 'Laisse un message')
            : waiting
              ? t('Waiting for an answer', 'Attend une réponse')
              : call.status === 'ringing'
                ? t(`${call.agent?.name} is calling`, `${call.agent?.name} appelle`)
                : `${call.agent?.name ?? t('In transfer', 'En transfert')}${call.onHold ? ` · ${t('on hold', 'en attente')}` : ''}`}
          {call.number && ` · ${call.number.label}`}
        </span>
      </span>
      {canListen &&
        (listening ? (
          <Button size="sm" onClick={phone.stopListening}>
            <Square size={14} /> {t('Stop', 'Arrêter')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={onCall}
            onClick={() => run(() => phone.listen(call.id))}
          >
            <Headphones size={15} /> {t('Listen', 'Écouter')}
          </Button>
        ))}
      <span className="num w-14 text-right text-lg font-semibold">{clock((now - since) / 1000)}</span>
    </li>
  );
}
