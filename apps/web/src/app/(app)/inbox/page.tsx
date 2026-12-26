'use client';
import { type CallView, formatPhone } from '@opencall/contracts';
import { ArrowDownLeft, ArrowUpRight, PhoneMissed, Search, Voicemail } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useState } from 'react';
import { clock, needsAttention, outcomeLabel, when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCalls, useMe } from '@/lib/queries';
import { Empty, Loading } from '@/ui/kit';
import { Tag } from '@/ui/tag';
import { CallDetail } from './call-detail';

export default function InboxPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

function Inbox() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get('call');
  const [view, setView] = useState('todo');
  const [mine, setMine] = useState(false);
  const [limit, setLimit] = useState(40);
  const [search, setSearch] = useState('');
  const query = new URLSearchParams({ view, mine: String(mine), limit: String(limit) });
  const deferred = useDeferredValue(search);
  if (deferred) query.set('search', deferred);
  const { data: calls, isPending } = useCalls(query.toString());
  const select = (id: string | null) =>
    router.replace(id ? `/inbox?call=${id}` : '/inbox', { scroll: false });
  const views = [
    ['todo', t('To do', 'À traiter')],
    ['missed', t('Missed', 'Manqués')],
    ['voicemail', t('Voicemail', 'Messages')],
    ['all', t('All', 'Tous')],
    ['archived', t('Done', 'Traités')],
  ] as const;

  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)] xl:grid-cols-[23rem_minmax(0,1fr)]">
      <section
        className={`min-h-0 flex-col border-r border-rule bg-paper ${selected ? 'hidden xl:flex' : 'flex'}`}
        aria-label={t('Calls', 'Appels')}
      >
        <header className="grid gap-3 border-b border-rule px-5 pb-0 pt-5">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl">{t('Calls', 'Appels')}</h1>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={mine}
                onChange={(e) => setMine(e.target.checked)}
                className="size-4 accent-ink"
              />
              {t('Mine only', 'Les miens')}
            </label>
          </div>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-2.5 text-soft" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Name or number', 'Nom ou numéro')}
              aria-label={t('Search calls', 'Rechercher un appel')}
              className="h-9 w-full rounded-md bg-sheet pl-9 pr-3 placeholder:text-soft"
            />
          </div>
          <div role="tablist" className="-mx-1 flex gap-1 overflow-x-auto">
            {views.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={`whitespace-nowrap border-b-[3px] px-1.5 pb-2 pt-1 text-sm font-semibold ${
                  view === key ? 'border-cover text-ink' : 'border-transparent text-soft hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isPending ? (
            <Loading />
          ) : calls?.length ? (
            <ul>
              {calls.map((call) => (
                <Row
                  key={call.id}
                  call={call}
                  active={call.id === selected}
                  onSelect={() => select(call.id)}
                />
              ))}
              {calls.length === limit && limit < 100 && (
                <li className="p-4 text-center">
                  <button
                    type="button"
                    onClick={() => setLimit(100)}
                    className="font-semibold underline underline-offset-4"
                  >
                    {t('Show more', 'Voir plus')}
                  </button>
                </li>
              )}
            </ul>
          ) : (
            <Empty title={search ? t('No match', 'Aucun résultat') : t('Nothing here', 'Rien ici')}>
              {!search &&
                view === 'todo' &&
                t(
                  'Every call that ends lands here until someone marks it done.',
                  'Chaque appel terminé arrive ici jusqu’à ce que quelqu’un le marque comme traité.',
                )}
            </Empty>
          )}
        </div>
      </section>
      <section className={`min-h-0 overflow-y-auto ${selected ? '' : 'hidden xl:block'}`}>
        {selected ? (
          <CallDetail key={selected} id={selected} onClose={() => select(null)} />
        ) : (
          <Empty title={t('Pick a call', 'Choisissez un appel')}>
            {t(
              'Its recording, notes and history open here.',
              'Son enregistrement, ses notes et son historique s’ouvrent ici.',
            )}
          </Empty>
        )}
      </section>
    </div>
  );
}

function CallIcon({ call }: { call: CallView }) {
  if (call.outcome === 'voicemail') return <Voicemail size={18} className="text-stop" />;
  if (needsAttention(call)) return <PhoneMissed size={18} className="text-stop" />;
  if (call.direction === 'outbound') return <ArrowUpRight size={18} className="text-soft" />;
  return <ArrowDownLeft size={18} className="text-live" />;
}

function Row({ call, active, onSelect }: { call: CallView; active: boolean; onSelect: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active}
        data-testid="call-row"
        className={`grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-3 border-b border-rule px-5 py-3 text-left ${
          active ? 'bg-cover/25 shadow-[inset_4px_0_var(--cover)]' : 'hover:bg-sheet'
        }`}
      >
        <span className="pt-0.5">
          <CallIcon call={call} />
        </span>
        <span className="min-w-0">
          <span className={`block truncate font-semibold ${call.contact ? '' : 'num'}`}>
            {call.contact?.name ?? formatPhone(call.remote, country)}
          </span>
          <span className="block truncate text-sm text-soft">
            {outcomeLabel(call, t)}
            {call.talkSec > 0 && ` · ${clock(call.talkSec)}`}
            {call.number && ` · ${call.number.label}`}
          </span>
          {call.tags.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {call.tags.map((tag) => (
                <Tag key={tag.id} {...tag} />
              ))}
            </span>
          )}
        </span>
        <time dateTime={call.startedAt} className="num pt-0.5 text-sm text-soft">
          {when(call.startedAt, language)}
        </time>
      </button>
    </li>
  );
}
