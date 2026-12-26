'use client';
import { type ContactView, formatPhone } from '@opencall/contracts';
import { FileUp, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useContacts, useMe, usePhoneRules } from '@/lib/queries';
import { Button, Empty, Failure, IconButton, moveInGroup, SearchField, Skeleton } from '@/ui/kit';
import { contactAt, fullName, letterOf } from './data';

/** The server gives no more than this at once. */
const LIMIT = 500;

/** By letter, surnames first. */
export function ContactList({
  selected,
  onAdd,
  onImport,
}: {
  selected: string | null;
  onAdd: () => void;
  /** Absent: this person may not. */
  onImport?: () => void;
}) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const search = useDeferredValue(typed.trim());
  const { data: contacts, isError, refetch } = useContacts(search);
  const { data: rules = [] } = usePhoneRules();
  const refused = new Set(rules.filter((r) => r.doNotCall).map((r) => r.e164));
  const list = useRef<HTMLDivElement>(null);
  const loaded = !!contacts;
  // A contact opened from elsewhere is somewhere down the list.
  useEffect(() => {
    if (loaded) list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [loaded]);
  return (
    <section className="flex min-h-0 flex-col" aria-label={t('Contacts', 'Contacts')}>
      <h1 className="sr-only">{t('Contacts', 'Contacts')}</h1>
      <div className="flex min-h-14 items-center gap-2 border-b border-rule px-3">
        <SearchField
          value={typed}
          onChange={setTyped}
          label={t('Search contacts', 'Rechercher un contact')}
          className="min-w-0 flex-1"
        />
        {onImport && (
          <IconButton label={t('Import contacts', 'Importer des contacts')} onClick={onImport}>
            <FileUp size={16} />
          </IconButton>
        )}
        <Button variant="secondary" onClick={onAdd} aria-label={t('New contact', 'Nouveau contact')}>
          <UserPlus size={16} />
          <span className="max-sm:hidden">{t('New contact', 'Nouveau contact')}</span>
        </Button>
      </div>
      <div
        ref={list}
        role="group"
        aria-label={t('Contacts by letter', 'Contacts par lettre')}
        className="focus-inset min-h-0 flex-1 overflow-y-auto pb-6"
        onKeyDown={(e) => moveInGroup(e, '[data-row]')}
      >
        {contacts?.length ? (
          [...Map.groupBy(contacts, letterOf)].map(([letter, people]) => (
            <section key={letter} aria-label={letter}>
              <h2 className="sticky top-0 z-10 border-b border-ink bg-paper px-4 pb-1.5 pt-3 text-md">
                {letter}
              </h2>
              <ul>
                {people.map((c) => (
                  <Row
                    key={c.id}
                    contact={c}
                    phone={c.phones.find((p) => !refused.has(p))}
                    selected={c.id === selected}
                  />
                ))}
              </ul>
            </section>
          ))
        ) : contacts ? (
          <Empty
            title={search ? t('No match', 'Aucun résultat') : t('No contact yet', 'Pas encore de contact')}
          >
            {search
              ? t(
                  'Search a name, a company, an email or a part of a number.',
                  'Cherchez un nom, une entreprise, un e-mail ou une partie d’un numéro.',
                )
              : t(
                  'Saved contacts are recognised when they call. You can also save one from any call.',
                  'Les contacts enregistrés sont reconnus quand ils appellent. Vous pouvez aussi en créer un depuis un appel.',
                )}
            {!search && onImport && (
              <span className="mt-4 block">
                <Button onClick={onImport}>
                  <FileUp size={16} /> {t('Import contacts', 'Importer des contacts')}
                </Button>
              </span>
            )}
          </Empty>
        ) : isError ? (
          <Failure onRetry={refetch} />
        ) : (
          <Skeleton rows={9} className="p-4" />
        )}
        {contacts?.length === LIMIT && (
          <p className="px-4 pt-4 text-soft">
            {t(
              `The first ${LIMIT} are shown. Search to find the others.`,
              `Les ${LIMIT} premiers sont affichés. Cherchez pour trouver les autres.`,
            )}
          </p>
        )}
      </div>
    </section>
  );
}

function Row({
  contact: c,
  phone,
  selected,
}: {
  contact: ContactView;
  /** The first number that may be called. None: this person asked not to be. */
  phone?: string;
  selected: boolean;
}) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const name = fullName(c);
  return (
    <li className="border-b border-rule">
      <Link
        href={contactAt(c.id)}
        scroll={false}
        data-row
        data-testid="contact-row"
        aria-current={selected ? 'true' : undefined}
        className={`grid min-h-10 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-1.5 text-left max-lg:min-h-14 ${
          selected ? 'bg-select' : 'hover:bg-well'
        }`}
      >
        <span className="truncate">
          {/* The bold word is the one that the list follows. */}
          {c.firstName && c.lastName ? (
            <>
              {c.firstName} <span className="font-semibold">{c.lastName}</span>
            </>
          ) : (
            <span className="font-semibold">{name}</span>
          )}
          {c.company && c.company !== name && <span className="text-soft"> {c.company}</span>}
        </span>
        <span className="num whitespace-nowrap text-right text-soft">
          {phone ? (
            formatPhone(phone, country)
          ) : (
            <span className="text-stop">{t('do not call', 'ne pas appeler')}</span>
          )}
        </span>
      </Link>
    </li>
  );
}
