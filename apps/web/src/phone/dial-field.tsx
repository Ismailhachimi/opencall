'use client';
import { formatPhone, nationalPhone, readPhone } from '@opencall/contracts';
import { type FormEvent, useDeferredValue, useId, useState } from 'react';
import { phonePlace } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useContacts, useLastPeople, useMe, useNumbers } from '@/lib/queries';
import { CountryPicker } from '@/ui/phone-input';
import { emptyDialer, FIELD_ID, fillDialer, focusField, useDialer } from './dialer';
import { run } from './run';
import { dial, usePhone } from './store';

export const DIAL_FORM = 'dial';

/** The number that is written, and the line that calls it. */
export function useDialing() {
  const { to, from, country: chosen, filled } = useDialer();
  const { data: numbers } = useNumbers();
  const home = useMe().data?.workspace?.country;
  const busy = usePhone((s) => s.busy);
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
    busy,
    ready: !!number && !!line && !busy,
  };
}

/** One field to look for somebody and to dial. */
export function DialField({ className = '' }: { className?: string }) {
  const t = useT();
  const { language } = useLanguage();
  const list = useId();
  const { to, line, home, country, number, ready, busy } = useDialing();
  const digits = /\d/.test(to) && !/\p{L}/u.test(to);
  const [open, setOpen] = useState(false);
  /** Call was asked for, and could not be done: the field says what is missing. */
  const [asked, setAsked] = useState(false);
  const [at, setAt] = useState(-1);
  const search = useDeferredValue(to.trim());
  const { data: contacts = [], isPlaceholderData } = useContacts(open ? search : '');
  // A whole number needs no suggestion. The answer to other words is not one either: Enter would pick a stranger.
  const answered = !isPlaceholderData && search === to.trim();
  const empty = !to.trim();
  const { data: last = [] } = useLastPeople(open && empty);
  const found = !open
    ? []
    : empty
      ? last.slice(0, 6).map((call) => ({
          phone: call.remote,
          name: call.contact?.name,
          company: call.contact?.company,
        }))
      : answered && search.length > 1 && !number
        ? contacts
            .flatMap((c) =>
              c.phones.slice(0, 2).map((phone) => ({
                phone,
                name: `${c.firstName} ${c.lastName}`.trim() || c.company,
                company: c.company,
              })),
            )
            .slice(0, 6)
        : [];
  const pick = (phone: string) => {
    fillDialer(phone);
    setOpen(false);
    setAt(-1);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) return void run(() => dial(line!.id, number!).then(emptyDialer));
    if (busy) return;
    focusField();
    setOpen(true);
    setAsked(true);
  };
  return (
    <form id={DIAL_FORM} onSubmit={submit} className={`relative ${className}`}>
      <input
        id={FIELD_ID}
        role="combobox"
        aria-label={t('Number to call', 'Numéro à appeler')}
        aria-expanded={found.length > 0}
        aria-controls={list}
        aria-activedescendant={at >= 0 ? `${list}-${at}` : undefined}
        aria-autocomplete="list"
        aria-keyshortcuts="/"
        autoComplete="off"
        enterKeyHint="search"
        value={to}
        placeholder={t('Name or number to call', 'Nom ou numéro à appeler')}
        onChange={(e) => {
          useDialer.setState({
            to: e.target.value,
            filled: false,
            ...(!e.target.value && { country: undefined }),
          });
          setOpen(true);
          setAsked(false);
          setAt(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setAsked(false);
          setAt(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (to) emptyDialer();
            else e.currentTarget.blur();
          }
          if (!found.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
          }
          // Enter first writes the number, where everybody can read it. The next one calls.
          // The last people are only proposed: nobody is chosen before the arrows.
          if (e.key === 'Enter' && (!empty || at >= 0)) {
            e.preventDefault();
            pick(found[Math.max(0, at)]!.phone);
          }
        }}
        className={`num h-10 w-full text-ellipsis rounded-md border border-field bg-paper pl-3 text-lg text-ink placeholder:text-soft max-lg:h-11 ${digits ? 'pr-22' : 'pr-3'}`}
      />
      {digits && (
        <span className="absolute inset-y-1 right-1">
          <CountryPicker
            value={country}
            onChange={(chosen) =>
              // Another country for the same digits: a prefix that was written would win over it.
              useDialer.setState({
                to: number ? nationalPhone(number) : to,
                country: chosen,
                filled: false,
              })
            }
            className="h-full"
          />
        </span>
      )}
      <div
        id={list}
        role="listbox"
        aria-label={empty ? t('Last calls', 'Derniers appels') : t('Contacts', 'Contacts')}
        hidden={!found.length}
        className="absolute left-0 top-full z-30 mt-1 w-full min-w-72 border border-field bg-paper text-ink"
      >
        {found.length > 0 && (empty || asked) && (
          <div role="presentation" className="border-b border-rule px-3 py-1.5 text-sm text-soft">
            {empty
              ? t('Last calls', 'Derniers appels')
              : digits
                ? t('This number is not complete. Did you mean:', 'Ce numéro est incomplet. Est-ce :')
                : t('Choose who to call:', 'Choisissez qui appeler :')}
          </div>
        )}
        {found.map(({ phone, name, company }, i) => (
          <div
            key={phone}
            id={`${list}-${i}`}
            role="option"
            aria-selected={i === at}
            tabIndex={-1}
            // Before the field loses the focus and closes the list.
            onPointerDown={(e) => {
              e.preventDefault();
              pick(phone);
            }}
            className={`cursor-pointer border-b border-rule px-3 py-1.5 last:border-0 ${i === at ? 'bg-select' : 'hover:bg-well'}`}
          >
            <span className="num block truncate font-semibold">{name || formatPhone(phone, home)}</span>
            <span className="num block truncate text-sm text-soft">
              {[name && formatPhone(phone, home), phonePlace(phone, language), company !== name && company]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        ))}
      </div>
      {open && !found.length && (asked && !/\p{L}/u.test(to) ? <Missing /> : <NoMatch search={search} />)}
    </form>
  );
}

const NOTE =
  'absolute left-0 top-full z-30 mt-1 w-full min-w-72 border border-field bg-paper px-3 py-2 text-soft';

/** Why Call did nothing. */
function Missing() {
  const t = useT();
  const { to, line } = useDialing();
  return (
    <p role="status" className={NOTE}>
      {!line
        ? t('You have no number to call from yet.', 'Vous n’avez pas encore de numéro pour appeler.')
        : to.trim()
          ? t('This number is not complete.', 'Ce numéro est incomplet.')
          : t('Write a name or a number.', 'Écrivez un nom ou un numéro.')}
    </p>
  );
}

/** Silence would look like a slow search. Digits are a number on its way: they need no answer. */
function NoMatch({ search }: { search: string }) {
  const t = useT();
  const { data, isPlaceholderData } = useContacts(search);
  if (search.length < 2 || !/\p{L}/u.test(search) || !data || data.length || isPlaceholderData) return null;
  return (
    <p role="status" className={NOTE}>
      {t('No contact with this name.', 'Aucun contact à ce nom.')}
    </p>
  );
}
