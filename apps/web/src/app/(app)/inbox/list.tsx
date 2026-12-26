'use client';
import { Search, X } from 'lucide-react';
import { type ReactNode, useDeferredValue, useState } from 'react';
import { daysUntil, needsAttention } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useCallbacks, useCalls, useMe } from '@/lib/queries';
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
import { isWaiting } from './actions';
import { CallRow, CurrentRow, PersonRow, PromiseRow } from './rows';

type View = 'todo' | 'missed' | 'voicemail' | 'all' | 'archived';

export function CallList({
  selected,
  onSelect,
  className = '',
}: {
  selected: string | null;
  onSelect: (id: string) => void;
  className?: string;
}) {
  const t = useT();
  const current = usePhone((s) => s.live.current);
  const { data: me } = useMe();
  const [view, setView] = useState<View>('todo');
  const [mine, setMine] = useState(false);
  const [limit, setLimit] = useState(40);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const deferred = useDeferredValue(search.trim());
  const query = new URLSearchParams({ view, mine: String(mine), limit: String(limit) });
  // What was said counts too, where there are transcripts.
  if (deferred) {
    query.set('search', deferred);
    query.set('spoken', 'true');
  }
  const { data: calls, isPending, isError, refetch } = useCalls(query.toString());
  const { data: callbacks, isPending: waitingForPeople } = useCallbacks();
  // During a call the bar has no field: the same key looks in the list.
  useShortcut('/', () => setSearching(true), !!current);

  const groups = view === 'todo' && !deferred;
  const isMine = (person: { id: string } | null) => !mine || person?.id === me?.member?.id;
  const people = groups ? (callbacks?.people.filter((p) => isMine(p.assignee)) ?? []) : [];
  const promises = groups ? (callbacks?.promises.filter((p) => isMine(p.agent)) ?? []) : [];
  // A person who waits has one line above: the same calls are not listed twice.
  const rest = groups ? calls?.filter((c) => !(needsAttention(c) && isWaiting(callbacks, c.remote))) : calls;
  const late = promises.filter((p) => p.due && daysUntil(p.due) < 0).length;
  const row = (id: string) => ({ selected: id === selected, onSelect: () => onSelect(id) });

  let body: ReactNode;
  if (isPending || (groups && waitingForPeople)) body = <Skeleton rows={6} className="px-4 py-5" />;
  else if (isError) body = <Failure onRetry={refetch} />;
  else if (!people.length && !promises.length && !rest?.length) {
    body = (
      <Empty title={deferred ? t('No match', 'Aucun résultat') : t('Nothing here', 'Rien ici')}>
        {groups &&
          t(
            'Every call that ends lands here until someone marks it done.',
            'Chaque appel terminé arrive ici jusqu’à ce que quelqu’un le marque comme traité.',
          )}
      </Empty>
    );
  } else {
    const titled = people.length > 0 || promises.length > 0;
    body = (
      <>
        {people.length > 0 && (
          <Group
            title={t('To call back', 'À rappeler')}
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
            title={t('Promised on the phone', 'Promis au téléphone')}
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
              calls!.length === limit
                ? t(`the last ${rest.length}`, `les ${rest.length} derniers`)
                : rest.length === 1
                  ? t('1 call', '1 appel')
                  : t(`${rest.length} calls`, `${rest.length} appels`)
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
      value={mine ? 'mine' : 'all'}
      onChange={(e) => setMine(e.target.value === 'mine')}
      className={className}
    >
      <option value="all">{t('Everyone', 'Toute l’équipe')}</option>
      <option value="mine">{t('Mine', 'Les miens')}</option>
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
                { key: 'voicemail', label: t('Voicemail', 'Messages') },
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
            onClick={() => {
              setSearching(!searching);
              setSearch('');
            }}
          >
            {searching ? <X size={16} /> : <Search size={16} />}
          </IconButton>
          {whose('w-32! max-sm:hidden')}
        </div>
        {searching && (
          <div className="flex gap-2 border-t border-rule px-4 py-2">
            <SearchField
              ref={(field) => field?.focus()}
              value={search}
              onChange={setSearch}
              label={t('Name, number or words said', 'Nom, numéro ou mots prononcés')}
              onKeyDown={(e) => e.key === 'Escape' && !search && setSearching(false)}
            />
            {whose('w-40! sm:hidden')}
          </div>
        )}
      </header>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrows go from row to row */}
      <div
        className="focus-inset min-h-0 flex-1 overflow-y-auto pb-6 [--focus-offset:-2px]"
        onKeyDown={(e) => moveInGroup(e, '[data-row]')}
      >
        {current && !deferred && (
          <ul>
            <CurrentRow call={current} {...row(current.id)} />
          </ul>
        )}
        {body}
      </div>
    </section>
  );
}

function Group({ title, note, children }: { title: ReactNode; note: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title && (
        <SectionTitle under note={note} className="px-4 pt-4">
          {title}
        </SectionTitle>
      )}
      <ul>{children}</ul>
    </section>
  );
}
