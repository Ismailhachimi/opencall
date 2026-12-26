'use client';
import { formatPhone, isLikelyPhone, nationalPhone, readPhone, typePhone } from '@opencall/contracts';
import { ChevronDown, Delete, Phone, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, type ReactNode, useDeferredValue, useId, useRef, useState } from 'react';
import { phonePlace } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { useCan, useContacts, useLastPeople, useMe, useNumbers, usePhoneRules } from '@/lib/queries';
import { Button, IconButton, Panel, Tooltip } from '@/ui/kit';
import { CountryPicker } from '@/ui/phone-input';
import { closeDialer, emptyDialer, toggleDialer, useDialer } from './dialer';
import { Digits } from './keypad';
import { run } from './run';
import { dial, usePhone } from './store';

/** The number that is written, and the line that calls it. */
export function useDialing() {
  const { to, from, country: chosen, filled } = useDialer();
  const { data: numbers } = useNumbers();
  const home = useMe().data?.workspace?.country;
  const line = numbers?.find((n) => n.id === from) ?? numbers?.[0];
  const { country, e164: number } = readPhone(to, chosen ?? home ?? 'FR');
  return {
    to: filled && number ? formatPhone(number, home) : to,
    line,
    numbers,
    /** Of the organization. */
    home,
    /** Of the number that is written. */
    country,
    number,
  };
}

/** Opens the dialer. It does not say "Call": nobody is chosen yet. */
export function NewCall({ className }: { className: string }) {
  const t = useT();
  const open = useDialer((s) => s.open);
  const admin = useCan('admin');
  const { numbers, line } = useDialing();
  // Nothing to call with: a green button would promise a call. The first number comes instead.
  if (numbers && !line) {
    return admin ? (
      <Link
        href="/settings/numbers"
        className={`flex items-center justify-center bg-ink text-center font-semibold text-paper [--focus:var(--paper)] ${className}`}
      >
        <Plus size={20} />
        {t('Add a number', 'Ajouter un numéro')}
      </Link>
    ) : (
      <span />
    );
  }
  return (
    <Tooltip label={t('New call', 'Nouvel appel')} shortcut="/">
      <button
        type="button"
        aria-expanded={open}
        aria-keyshortcuts="/"
        onClick={toggleDialer}
        className={`flex items-center justify-center bg-go font-semibold text-white [--focus:var(--white)] ${className}`}
      >
        <Phone size={20} />
        {t('New call', 'Nouvel appel')}
      </button>
    </Tooltip>
  );
}

interface Person {
  phone: string;
  name?: string;
  company?: string;
}

/**
 * Who to call: a name, a number, or one of the last people. Everything with "Call" on it calls at once, and nothing
 * says "Call" before it can. Under the button on a large screen, a whole screen with keys on a phone.
 */
export function Dialer() {
  const t = useT();
  const desk = useDesk();
  const list = useId();
  const field = useRef<HTMLInputElement>(null);
  const admin = useCan('admin');
  const { to, line, numbers, home, country, number } = useDialing();
  const known = usePhone((s) => s.known);
  const busy = usePhone((s) => s.busy);
  const { data: rules = [] } = usePhoneRules();
  const refused = (phone: string) => rules.some((r) => r.e164 === phone && r.doNotCall);
  const [at, setAt] = useState<number | null>(null);

  /** Perhaps a digit short: it can be called, on purpose. */
  const doubt = !!number && !isLikelyPhone(number);
  const text = to.trim();
  const words = /\p{L}/u.test(text);
  const search = useDeferredValue(number ?? text);
  const { data: contacts = [], isPlaceholderData } = useContacts(search);
  const answered = !isPlaceholderData && search === (number ?? text);
  const { data: last = [] } = useLastPeople(!text);
  const owner = number && contacts.find((c) => c.phones.includes(number));
  const people: Person[] = !text
    ? last.slice(0, 8).map((c) => ({ phone: c.remote, name: c.contact?.name, company: c.contact?.company }))
    : number || search.length < 2
      ? []
      : contacts
          .flatMap((c) =>
            c.phones.slice(0, 3).map((phone) => ({ phone, name: nameOf(c), company: c.company })),
          )
          .slice(0, 8);
  // The first person with this name is chosen, and it shows. Digits or nothing choose nobody: the arrows do.
  const chosen = at ?? (words && people.length ? 0 : -1);

  const call = (phone: string) => {
    if (line && known && !busy && !refused(phone)) run(() => dial(line.id, phone).then(closeDialer));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (number) return doubt ? undefined : call(number);
    // The answer to the words before would call a stranger.
    const person = answered && people[chosen];
    if (person) call(person.phone);
  };
  const write = (to: string) => {
    useDialer.setState({ to, filled: false, ...(!to && { country: undefined }) });
    setAt(null);
  };

  const callNumber = number && (
    <Button
      type={doubt ? 'button' : 'submit'}
      onClick={doubt ? () => call(number) : undefined}
      variant={doubt ? 'secondary' : 'go'}
      busy={busy}
      disabled={refused(number)}
      className="num h-12! w-full min-w-0 text-md max-lg:h-14!"
    >
      <Phone size={18} />
      <span className="truncate">
        {doubt
          ? t('Call anyway', 'Appeler quand même')
          : t(`Call ${formatPhone(number, home)}`, `Appeler ${formatPhone(number, home)}`)}
      </span>
    </Button>
  );

  const body = !known ? (
    <Note>{t('Connecting to the server…', 'Connexion au serveur…')}</Note>
  ) : numbers && !line ? (
    <Note>
      {t('You have no number to call from yet.', 'Vous n’avez pas encore de numéro pour appeler.')}{' '}
      {admin && (
        <Link href="/settings/numbers" onClick={closeDialer} className="link">
          {t('Add one', 'En ajouter un')}
        </Link>
      )}
    </Note>
  ) : number ? (
    <div className="p-4 max-lg:text-center">
      <Whose
        name={owner ? nameOf(owner) : undefined}
        phone={number}
        company={owner ? owner.company : undefined}
      />
      {doubt && (
        <p className="mt-1 text-soft">{t('A digit may be missing.', 'Il manque peut-être un chiffre.')}</p>
      )}
      {refused(number) && (
        <p className="mt-1 font-semibold text-stop">
          {t('This person asked not to be called.', 'Cette personne a demandé à ne pas être appelée.')}
        </p>
      )}
      {desk && <div className="mt-3">{callNumber}</div>}
    </div>
  ) : (
    <>
      {!words && text && (
        <Note>{t('This number is not complete yet.', 'Ce numéro n’est pas encore complet.')}</Note>
      )}
      {!text && !last.length && <Note>{t('Write a name or a number.', 'Écrivez un nom ou un numéro.')}</Note>}
      {words && search.length > 1 && answered && !people.length && (
        <Note>{t('No contact with this name.', 'Aucun contact à ce nom.')}</Note>
      )}
      {people.length > 0 && (
        <p aria-hidden className="px-4 pb-1 pt-3 text-sm text-soft">
          {text ? t('Contacts', 'Contacts') : t('Last calls', 'Derniers appels')}
        </p>
      )}
      <div
        id={list}
        role="listbox"
        aria-label={text ? t('Contacts', 'Contacts') : t('Last calls', 'Derniers appels')}
        hidden={!people.length}
      >
        {people.map((person, i) => (
          <Row
            key={person.phone}
            id={`${list}-${i}`}
            person={person}
            chosen={i === chosen}
            refused={refused(person.phone)}
            onCall={() => call(person.phone)}
          />
        ))}
      </div>
    </>
  );

  return (
    <Panel
      label={t('New call', 'Nouvel appel')}
      onClose={closeDialer}
      className={
        desk
          ? 'left-18 top-full w-[440px] border-t-0'
          : 'fixed! inset-0 z-50! border-0 pb-[env(safe-area-inset-bottom)]'
      }
    >
      <form onSubmit={submit} className={desk ? '' : 'flex h-full flex-col'}>
        {!desk && (
          <div className="flex items-center gap-3 border-b border-rule py-2 pl-4 pr-2">
            <LineChoice className="flex-1" />
            <IconButton label={t('Close', 'Fermer')} onClick={closeDialer}>
              <X size={22} />
            </IconButton>
          </div>
        )}
        <div className="flex items-center border-b border-ink">
          <input
            ref={field}
            role="combobox"
            aria-label={t('Number to call', 'Numéro à appeler')}
            aria-expanded={!!line && people.length > 0}
            aria-controls={list}
            aria-activedescendant={chosen >= 0 ? `${list}-${chosen}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            enterKeyHint="go"
            value={to}
            placeholder={t('Name or number', 'Nom ou numéro')}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && to) {
                e.stopPropagation();
                emptyDialer();
              }
              if (!people.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
              e.preventDefault();
              const from = e.key === 'ArrowUp' && chosen < 0 ? 0 : chosen;
              setAt((from + (e.key === 'ArrowDown' ? 1 : -1) + people.length) % people.length);
            }}
            className="num h-14 min-w-0 flex-1 bg-transparent px-4 text-xl outline-none placeholder:text-soft"
          />
          {!words && (
            <CountryPicker
              value={country}
              onChange={(chosen) => {
                // Another country for the same digits: a prefix that was written would win over it.
                useDialer.setState({
                  to: number ? nationalPhone(number) : to,
                  country: chosen,
                  filled: false,
                });
                if (desk) field.current?.focus();
              }}
              className="mr-2 h-10 max-lg:h-11"
            />
          )}
          {!desk && to && (
            <IconButton
              label={t('Delete the last digit', 'Effacer le dernier chiffre')}
              onClick={() => write(to.replace(/[^\d+*#\p{L}]*.$/u, ''))}
            >
              <Delete size={22} />
            </IconButton>
          )}
        </div>
        <div className={desk ? 'max-h-[60vh] overflow-y-auto' : 'min-h-0 flex-1 overflow-y-auto'}>{body}</div>
        {!desk && (
          <>
            <Digits
              onPress={(key) => write(typePhone(`${to}${key}`, country))}
              className="border-t border-rule"
            />
            {/* The keys do not move when the number is whole. */}
            <div className="h-20 shrink-0 bg-paper p-3">{known && line && callNumber}</div>
          </>
        )}
      </form>
    </Panel>
  );
}

const nameOf = (c: { firstName: string; lastName: string; company: string }) =>
  `${c.firstName} ${c.lastName}`.trim() || c.company;

const Note = ({ children }: { children: ReactNode }) => (
  <p role="status" className="p-4 text-soft">
    {children}
  </p>
);

function Whose({ name, phone, company }: Person) {
  const { language } = useLanguage();
  const { home } = useDialing();
  return (
    <span className="num block min-w-0">
      <span className="block truncate font-semibold">{name || formatPhone(phone, home)}</span>
      <span className="block truncate text-sm text-soft">
        {[name && formatPhone(phone, home), phonePlace(phone, language), company !== name && company]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  );
}

function Row({
  id,
  person,
  chosen,
  refused,
  onCall,
}: {
  id: string;
  person: Person;
  chosen: boolean;
  refused: boolean;
  onCall: () => void;
}) {
  const t = useT();
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field has the focus, and its arrows and Enter do the same
    <div
      id={id}
      role="option"
      aria-selected={chosen}
      aria-disabled={refused}
      tabIndex={-1}
      // The field keeps the focus.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onCall}
      className={`flex min-h-14 items-center gap-3 border-t border-rule px-4 py-2 ${refused ? '' : 'cursor-pointer'} ${chosen ? 'bg-select' : refused ? '' : 'hover:bg-well'}`}
    >
      <span className="min-w-0 flex-1">
        <Whose {...person} />
      </span>
      {refused ? (
        <span className="shrink-0 text-sm text-stop">{t('do not call', 'ne pas appeler')}</span>
      ) : (
        <span className="flex shrink-0 items-center gap-1.5 font-semibold text-live">
          <Phone size={16} /> {t('Call', 'Appeler')}
        </span>
      )}
    </div>
  );
}

/** The number that the other person will see: always whole. A long name gives way. */
export function LineChoice({ className = '' }: { className?: string }) {
  const t = useT();
  const { line, numbers = [], home } = useDialing();
  if (!line) return <span className={className} />;
  const several = numbers.length > 1;
  return (
    <span
      className={`num relative block min-w-0 rounded-md has-focus-visible:outline-2 has-focus-visible:outline-ink ${className}`}
    >
      <span className="block text-sm text-soft">{t('Call from', 'Appeler depuis')}</span>
      <span aria-hidden={several} className="flex h-6 items-center font-semibold">
        <span className="truncate">{line.label}</span>
        <span className="shrink-0 whitespace-pre"> · {formatPhone(line.e164, home)}</span>
        {several && <ChevronDown size={16} aria-hidden className="ml-1 shrink-0" />}
      </span>
      {several && (
        <select
          aria-label={t('Call from', 'Appeler depuis')}
          value={line.id}
          onChange={(e) => {
            useDialer.setState({ from: e.target.value });
            localStorage.setItem('opencall:number', e.target.value);
          }}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        >
          {numbers.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label} · {formatPhone(n.e164, home)}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}
