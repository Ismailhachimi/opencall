'use client';
import { formatPhone, type MissedPerson } from '@opencall/contracts';
import { Search, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, type RefObject, useEffect, useState } from 'react';
import { daysUntil, needsAttention } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useSideBySide } from '@/lib/media';
import { useCallbacks, useCalls, useMe, useMembers, useNumbers } from '@/lib/queries';
import { useShortcut } from '@/phone/shortcuts';
import { usePhone } from '@/phone/store';
import {
  Empty,
  Failure,
  IconButton,
  moveInGroup,
  SearchField,
  SectionTitle,
  Select,
  Skeleton,
  Tabs,
} from '@/ui/kit';
import { AnnounceOffer } from '../announce';
import { PretendCall, useCanPretend } from '../settings/numbers/pretend-call';
import { isWaiting, useMarkAllDone } from './actions';
import { FirstSteps } from './first-steps';
import { RecordingStopped, WhatIsRecorded } from './recording';
import { CallRow, CurrentRow, PersonRow, PromiseRow } from './rows';

type View = 'todo' | 'missed' | 'voicemail' | 'recorded' | 'all' | 'archived';

export function CallList({
  selected,
  onSelect,
  queue,
  className = '',
}: {
  selected: string | null;
  onSelect: (id: string) => void;
  /** Receives the calls left to handle, in the order of the screen. */
  queue: RefObject<string[]>;
  className?: string;
}) {
  const t = useT();
  const current = usePhone((s) => s.live.current);
  const { data: me } = useMe();
  const [view, setView] = useState<View>('todo');
  /** The tab to come back to after a search. Null: nobody is searching. */
  const [before, setBefore] = useState<View | null>(null);
  const searching = before !== null;
  /** `all`, `mine`, `none`, or somebody. The report opens the list of one person. */
  const asker = useSearchParams().get('who');
  const [who, setWho] = useState(asker ?? 'all');
  const { data: members = [] } = useMembers();
  const { data: numbers = [] } = useNumbers();
  /** One of our numbers. */
  const [line, setLine] = useState('');
  const canPretend = useCanPretend();
  const wide = useSideBySide();
  const allDone = useMarkAllDone();
  const [limit, setLimit] = useState(40);
  const [search, setSearch] = useState('');
  const asked = useSettled(search.trim());
  const query = new URLSearchParams({ view, limit: String(limit) });
  if (who === 'mine') query.set('mine', 'true');
  else if (who !== 'all') query.set('who', who);
  if (line) query.set('numberId', line);
  if (asked) {
    query.set('search', asked);
    // What was said counts too, where there are transcripts. Two letters would quote every conversation.
    if (asked.length > 2) query.set('spoken', 'true');
  }
  const { data: calls, isPending, isError, refetch } = useCalls(query.toString());
  const { data: callbacks, isPending: waitingForPeople } = useCallbacks();
  // During a call the bar has no field: the same key looks in the list.
  const openSearch = () => {
    if (searching) return;
    setBefore(view);
    // What somebody looks for may have been handled long ago. The tabs still narrow it.
    setView('all');
  };
  const closeSearch = () => {
    setView(before ?? 'todo');
    setBefore(null);
    setSearch('');
    setLine('');
  };
  useShortcut('/', openSearch, !!current);

  const groups = view === 'todo' && !asked && !line;
  const wanted = who === 'mine' ? me?.member?.id : who;
  const isMine = (person: { id: string } | null) =>
    who === 'all' || (who === 'none' ? !person : person?.id === wanted);
  const people = groups ? (callbacks?.people.filter((p) => isMine(p.assignee)) ?? []) : [];
  const promises = groups ? (callbacks?.promises.filter((p) => isMine(p.agent)) ?? []) : [];
  // A person who waits has one line above: the same calls are not listed twice.
  const rest = groups ? calls?.filter((c) => !(needsAttention(c) && isWaiting(callbacks, c.remote))) : calls;
  useEffect(() => {
    // Only there does a call that is done leave the list.
    queue.current = groups
      ? [...people.map((p) => p.callId), ...promises.map((p) => p.callId), ...(rest ?? []).map((c) => c.id)]
      : [];
  });
  const late = promises.filter((p) => p.due && daysUntil(p.due) < 0).length;
  const row = (id: string) => ({ selected: id === selected, onSelect: () => onSelect(id) });

  let body: ReactNode;
  if (isPending || (groups && waitingForPeople)) body = <Skeleton rows={6} className="px-4 py-5" />;
  else if (isError) body = <Failure onRetry={refetch} />;
  else if (groups && !asked && canPretend) {
    // On a large screen it has the place of the sheet.
    body = !wide && (
      <div className="px-4 py-8">
        <PretendCall main />
      </div>
    );
  } else if (!people.length && !promises.length && !rest?.length) {
    body = (
      <Empty
        title={
          asked
            ? t('No match', 'Aucun résultat')
            : groups
              ? t('Nothing to do', 'Rien à traiter')
              : view === 'recorded'
                ? t('No recorded call', 'Aucun appel enregistré')
                : t('Nothing here', 'Rien ici')
        }
      >
        {groups ? (
          t(
            'Every call that ends lands here until someone marks it done.',
            'Chaque appel terminé arrive ici jusqu’à ce que quelqu’un le marque comme traité.',
          )
        ) : view === 'recorded' && !asked ? (
          <WhatIsRecorded />
        ) : null}
      </Empty>
    );
  } else {
    const titled = people.length > 0 || promises.length > 0;
    body = (
      <>
        {people.length > 0 && (
          <Group
            title={t('To call back', 'À rappeler')}
            above={<Requests people={people} />}
            note={
              people.length === 1
                ? t('1 person', '1 personne')
                : t(
                    `${people.length} people, longest wait first`,
                    `${people.length} personnes, la plus longue attente d’abord`,
                  )
            }
          >
            {people.map((p) => (
              <PersonRow key={p.remote} person={p} {...row(p.callId)} />
            ))}
          </Group>
        )}
        {promises.length > 0 && (
          <Group
            title={t('Promised or planned', 'Promis ou prévu')}
            note={late > 0 && t(`${late} past the date`, late > 1 ? `${late} en retard` : '1 en retard')}
          >
            {promises.map((p) => (
              <PromiseRow key={p.callId} promise={p} {...row(p.callId)} />
            ))}
          </Group>
        )}
        {!!rest?.length && (
          <Group
            title={titled && t('To file', 'À classer')}
            note={
              <>
                {calls!.length === limit
                  ? t(`the last ${rest.length}`, `les ${rest.length} derniers`)
                  : rest.length === 1
                    ? t('1 call', '1 appel')
                    : t(`${rest.length} calls`, `${rest.length} appels`)}
                {groups && rest.length > 1 && (
                  <button
                    type="button"
                    disabled={allDone.isPending}
                    onClick={() => allDone.mutate(rest.map((c) => c.id))}
                    className="link ml-3 text-ink max-lg:h-11"
                  >
                    {t('Mark all done', 'Tout marquer traité')}
                  </button>
                )}
              </>
            }
          >
            {rest.map((call) => (
              <CallRow key={call.id} call={call} {...row(call.id)} />
            ))}
          </Group>
        )}
        {calls!.length === limit && limit < 100 && (
          <p className="p-4 text-center">
            <button type="button" onClick={() => setLimit(100)} className="link">
              {t('Show more', 'Voir plus')}
            </button>
          </p>
        )}
      </>
    );
  }

  const whose = (className: string) => (
    <Select
      aria-label={t('Whose calls', 'Appels de qui')}
      value={wanted === me?.member?.id ? 'mine' : who}
      onChange={(e) => {
        setWho(e.target.value);
        setLimit(40);
      }}
      className={className}
    >
      <option value="all">{t('Everyone', 'Toute l’équipe')}</option>
      <option value="mine">{t('Mine', 'Les miens')}</option>
      {members.length > 1 && (
        <optgroup label={t('Of one person', 'D’une personne')}>
          {members
            .filter((m) => m.id !== me?.member?.id)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          <option value="none">{t('Nobody in charge', 'Sans responsable')}</option>
        </optgroup>
      )}
    </Select>
  );
  return (
    <section
      aria-label={t('Calls', 'Appels')}
      className={`flex min-h-0 flex-col border-r border-rule bg-paper ${className}`}
    >
      <h1 className="sr-only">{t('Calls', 'Appels')}</h1>
      <header className="border-b border-rule">
        <div className="flex h-11 items-center gap-1 pl-2 pr-4">
          <span className="min-w-0 flex-1">
            <Tabs
              label={t('Which calls', 'Quels appels')}
              value={view}
              onChange={(next) => {
                setView(next);
                setLimit(40);
              }}
              items={[
                { key: 'todo', label: t('To handle', 'À traiter') },
                { key: 'missed', label: t('Missed', 'Manqués') },
                { key: 'voicemail', label: t('Voicemail', 'Messagerie') },
                { key: 'recorded', label: t('Recorded', 'Enregistrés') },
                { key: 'all', label: t('All', 'Tous') },
                { key: 'archived', label: t('Done', 'Traités') },
              ]}
            />
          </span>
          <IconButton
            label={
              searching
                ? t('Close the search', 'Fermer la recherche')
                : t('Search calls', 'Rechercher un appel')
            }
            aria-expanded={searching}
            onClick={searching ? closeSearch : openSearch}
          >
            {searching ? <X size={16} /> : <Search size={16} />}
          </IconButton>
          {whose('w-32! max-sm:hidden')}
        </div>
        {searching && (
          <div className="flex gap-2 border-t border-rule px-4 py-2 max-sm:flex-wrap">
            <SearchField
              ref={(field) => field?.focus()}
              value={search}
              onChange={setSearch}
              label={t('Name, number or words said', 'Nom, numéro ou mots prononcés')}
              onKeyDown={(e) => e.key === 'Escape' && !search && closeSearch()}
            />
            {numbers.length > 1 && (
              <Select
                aria-label={t('On which number', 'Sur quel numéro')}
                value={line}
                onChange={(e) => {
                  setLine(e.target.value);
                  setLimit(40);
                }}
                className="w-44!"
              >
                <option value="">{t('All numbers', 'Tous les numéros')}</option>
                {numbers.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label} · {formatPhone(n.e164, me?.workspace?.country)}
                  </option>
                ))}
              </Select>
            )}
            {whose('w-40! sm:hidden')}
          </div>
        )}
      </header>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrows go from row to row */}
      <div
        className="focus-inset min-h-0 flex-1 overflow-y-auto pb-6 [--focus-offset:-2px]"
        onKeyDown={(e) => moveInGroup(e, '[data-row]')}
      >
        {current && !asked && (
          <ul>
            <CurrentRow call={current} {...row(current.id)} />
          </ul>
        )}
        {view === 'todo' && !searching && (
          <>
            <RecordingStopped />
            <AnnounceOffer />
            <FirstSteps />
          </>
        )}
        {body}
      </div>
    </section>
  );
}

/** The text once nobody types any more: a search quotes conversations, and the server writes down who read them. */
function useSettled(text: string) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), text ? 300 : 0);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/** Taken since the evening before: the first thing to look at in the morning. */
function Requests({ people }: { people: MissedPerson[] }) {
  const t = useT();
  const evening = new Date();
  const tonight = evening.getHours() >= EVENING;
  if (!tonight) evening.setDate(evening.getDate() - 1);
  evening.setHours(EVENING, 0, 0, 0);
  const count = people.filter((p) => p.request?.note && new Date(p.since) >= evening).length;
  if (!count) return null;
  return (
    <p className="px-4 pt-4 font-semibold">
      {count === 1
        ? tonight
          ? t('1 request tonight', '1 demande ce soir')
          : t('1 request last night', '1 demande cette nuit')
        : tonight
          ? t(`${count} requests tonight`, `${count} demandes ce soir`)
          : t(`${count} requests last night`, `${count} demandes cette nuit`)}
    </p>
  );
}
const EVENING = 18;

function Group({
  title,
  note,
  above,
  children,
}: {
  title: ReactNode;
  note: ReactNode;
  above?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      {above}
      {title && (
        <SectionTitle under note={note} className="px-4 pt-4">
          {title}
        </SectionTitle>
      )}
      <ul>{children}</ul>
    </section>
  );
}
