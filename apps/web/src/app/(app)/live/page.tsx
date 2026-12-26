'use client';
import type { CallView, MemberPresence, MemberView } from '@opencall/contracts';
import { ArrowDownLeft, ArrowUpRight, Headphones, Square } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { clock, phoneName } from '@/lib/format';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { secondsSince, useNow } from '@/lib/now';
import { useActiveCalls, useCan, useMe, useMembers, useNumbers, usePresenceNames } from '@/lib/queries';
import { run } from '@/phone/run';
import * as phone from '@/phone/store';
import { usePhone } from '@/phone/store';
import { Button, Empty, Failure, PageHeader, PresenceDot, SectionTitle, Skeleton } from '@/ui/kit';
import { answer, closedUntil } from './answer';

/** Those who talk with the assistant do not wait for one of us. */
const isWaiting = (call: CallView) =>
  call.direction === 'inbound' && call.status === 'ringing' && !call.request;
const start = (call: CallView) => call.answeredAt ?? call.startedAt;
const oldestFirst = (a: CallView, b: CallView) => start(a).localeCompare(start(b));

/** What is happening right now: who waits, who talks, who is there. The server pushes every change. */
export default function LivePage() {
  const t = useT();
  const calls = useActiveCalls();
  const members = useMembers();
  const closed = useClosed();
  const { data: numbers } = useNumbers();
  const { data: me } = useMe();
  const supervisor = useCan('supervisor');
  const onCall = usePhone((s) => !!s.live.current);
  if (calls.isError || members.isError) {
    return (
      <Page>
        <Failure onRetry={() => Promise.all([calls.refetch(), members.refetch()])} />
      </Page>
    );
  }
  if (!calls.data || !members.data) {
    return (
      <Page>
        <Skeleton rows={6} className="max-w-[1104px] px-6 py-6 max-lg:px-4" />
      </Page>
    );
  }
  if (numbers && !numbers.length && !calls.data.length) {
    return (
      <Page>
        <NoNumber />
      </Page>
    );
  }
  const waiting = calls.data.filter(isWaiting).sort(oldestFirst);
  const others = calls.data.filter((c) => !isWaiting(c)).sort(oldestFirst);
  const alone = (c: CallView) => c.status === 'voicemail' || (c.status === 'ringing' && !!c.request);
  const messages = others.filter(alone);
  const talking = others.filter((c) => !alone(c));
  const available = members.data.filter((m) => m.presence === 'available').length;
  return (
    <Page>
      <div className="max-w-[1104px] px-6 pb-10 pt-6 max-lg:px-4">
        <h2 className="text-2xl max-sm:text-xl" data-testid="answer">
          {answer(waiting.length, available, t, closed)}
        </h2>
        <div className="mt-7 grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="grid gap-8">
            <Calls
              title={t('Waiting for an answer', 'Attendent une réponse')}
              note={waiting.length > 1 && t('longest wait first', 'la plus longue attente d’abord')}
              empty={t('No call is waiting.', 'Aucun appel n’attend.')}
            >
              {waiting.map((call) => (
                <Waiting key={call.id} call={call} />
              ))}
            </Calls>
            <Calls
              title={t('On the phone', 'Au téléphone')}
              note={
                supervisor &&
                onCall &&
                talking.some((c) => c.status === 'in_progress' && c.agent?.id !== me?.member?.id) &&
                t(
                  'finish your call to listen to one of these',
                  'terminez votre appel pour en écouter un autre',
                )
              }
              empty={t(
                'Nobody is on the phone. Calls appear here the moment they start.',
                'Personne n’est au téléphone. Les appels apparaissent ici dès qu’ils commencent.',
              )}
            >
              {talking.map((call) => (
                <Talking key={call.id} call={call} />
              ))}
            </Calls>
            {messages.length > 0 && (
              <Calls title={t('Leaving a message', 'Laissent un message')}>
                {messages.map((call) => (
                  <Talking key={call.id} call={call} />
                ))}
              </Calls>
            )}
          </div>
          <Team members={members.data} />
        </div>
      </div>
    </Page>
  );
}

/** Nobody can call: saying who is free would only hide it. */
function NoNumber() {
  const t = useT();
  const router = useRouter();
  const admin = useCan('admin');
  return (
    <Empty title={t('Nobody can call you yet', 'Personne ne peut encore vous appeler')}>
      <p>
        {t(
          'There is no phone number. Once there is one, its calls appear here the moment they start.',
          'Il n’y a pas de numéro de téléphone. Dès qu’il y en aura un, ses appels apparaîtront ici.',
        )}{' '}
        {!admin && t('An administrator can add one.', 'Un administrateur peut en ajouter un.')}
      </p>
      {admin && (
        <Button className="mt-4" onClick={() => router.push('/settings/numbers')}>
          {t('Add a number', 'Ajouter un numéro')}
        </Button>
      )}
    </Empty>
  );
}

/** Said when no number is open. Asked again each minute: nothing tells the page that the hour has come. */
function useClosed() {
  const t = useT();
  const { language } = useLanguage();
  const timezone = useMe().data?.workspace?.timezone;
  const { data: numbers } = useNumbers(60_000);
  if (!numbers?.length || !timezone || numbers.some((n) => n.openNow)) return undefined;
  const [next = null] = numbers.flatMap((n) => n.opensAt ?? []).sort();
  return closedUntil(next, timezone, t, language);
}

function Page({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <>
      <PageHeader title={t('Live', 'Direct')} />
      {children}
    </>
  );
}

function Calls({
  title,
  note,
  empty,
  children,
}: {
  title: string;
  note?: ReactNode;
  /** Without it, the section is only there with calls. */
  empty?: string;
  children: ReactNode[];
}) {
  return (
    <section className="min-w-0">
      <SectionTitle under note={note}>
        {title}
        {children.length > 0 && <span className="num font-normal"> {children.length}</span>}
      </SectionTitle>
      {children.length ? <ul>{children}</ul> : <p className="py-3 text-soft">{empty}</p>}
    </section>
  );
}

/** The person on the phone, with their company, on one line. */
function Who({ call }: { call: CallView }) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const name = call.contact?.name ?? phoneName(call.remote, country, t);
  return (
    <span className="num block truncate">
      <span className="font-semibold">{name}</span>
      {call.contact?.company && call.contact.company !== name && (
        <span className="text-soft"> {call.contact.company}</span>
      )}
    </span>
  );
}
/** Counts from the moment that matters: the first ring, or the answer. */
function Timer({ from, className = '' }: { from: string; className?: string }) {
  const now = useNow();
  return (
    <span className={`num w-14 shrink-0 text-right font-semibold ${className}`}>
      {clock(secondsSince(from, now))}
    </span>
  );
}
const ROW = 'flex min-h-12 items-center gap-4 border-b border-rule py-1.5 max-lg:min-h-14';

function Waiting({ call }: { call: CallView }) {
  const t = useT();
  const { language } = useLanguage();
  const since = new Date(call.startedAt).toLocaleTimeString(localeOf(language), {
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <li className={ROW} data-testid="waiting-call">
      <span className="min-w-0 flex-1">
        <Who call={call} />
        <span className="num block truncate text-sm text-soft">
          {[call.number?.label, t(`since ${since}`, `depuis ${since}`)].filter(Boolean).join(', ')}
        </span>
      </span>
      <Timer from={call.startedAt} className="text-wait" />
    </li>
  );
}

function Talking({ call }: { call: CallView }) {
  const t = useT();
  const { data: me } = useMe();
  const supervisor = useCan('supervisor');
  const listening = usePhone((s) => s.listening === call.id);
  const onCall = usePhone((s) => !!s.live.current);
  const inbound = call.direction === 'inbound';
  const Icon = inbound ? ArrowDownLeft : ArrowUpRight;
  const canListen = supervisor && call.status === 'in_progress' && call.agent?.id !== me?.member?.id;
  const state =
    call.status === 'ringing' && !call.request
      ? t('calling', 'appel en cours')
      : call.onHold
        ? t('on hold', 'en attente')
        : null;
  const who =
    call.agent?.name ??
    (call.status === 'voicemail'
      ? t('Voicemail', 'Messagerie')
      : call.request
        ? t('Assistant', 'Assistant')
        : t('In transfer', 'En transfert'));
  return (
    <li className={ROW} data-testid="live-call">
      <Icon
        size={16}
        role="img"
        aria-label={inbound ? t('Received', 'Reçu') : t('Placed', 'Passé')}
        className="text-soft"
      />
      <span className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center">
        <span className="truncate font-semibold">{who}</span>
        <span className="min-w-0">
          <Who call={call} />
          <span className="block truncate text-sm text-soft">
            {call.number?.label}
            {call.number && state && ', '}
            {state && <span className={call.onHold ? 'text-wait' : ''}>{state}</span>}
          </span>
        </span>
      </span>
      {canListen &&
        (listening ? (
          <Button size="sm" onClick={phone.stopListening}>
            <Square size={16} /> {t('Stop', 'Arrêter')}
          </Button>
        ) : onCall ? null : (
          <Button size="sm" variant="secondary" onClick={() => run(() => phone.listen(call.id))}>
            <Headphones size={16} /> {t('Listen', 'Écouter')}
          </Button>
        ))}
      <Timer from={start(call)} />
    </li>
  );
}

const ORDER: MemberPresence[] = ['available', 'on_call', 'away', 'offline'];

/** Grouped by what they can do now, those who can answer first. */
function Team({ members }: { members: MemberView[] }) {
  const t = useT();
  const label = usePresenceNames();
  return (
    <section className="min-w-0">
      <SectionTitle under>{t('Team', 'Équipe')}</SectionTitle>
      {ORDER.map((presence) => {
        const people = members
          .filter((m) => m.presence === presence)
          .sort((a, b) => a.name.localeCompare(b.name));
        // Nobody free is news. Nobody away is not.
        if (!people.length && presence !== 'available') return null;
        return (
          <div key={presence} className="border-b border-rule py-2.5">
            <h3 className="flex items-center gap-2 text-sm font-normal text-soft">
              <PresenceDot presence={presence} />
              {label[presence]}
              <span className="num ml-auto">{people.length}</span>
            </h3>
            {people.length > 0 && (
              <ul className="mt-1 grid gap-x-4 pl-4 max-xl:sm:grid-cols-2">
                {people.map((m) => (
                  <li
                    key={m.id}
                    className={`truncate leading-6 ${presence === 'offline' ? 'text-soft' : 'font-semibold'}`}
                  >
                    {m.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
