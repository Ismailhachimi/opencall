'use client';
import { formatPhone, toE164 } from '@opencall/contracts';
import { type FormEvent, useDeferredValue, useId, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useContacts, useMe, useNumbers } from '@/lib/queries';
import { FIELD_ID, useDialer } from './dialer';
import { run } from './run';
import { dial, usePhone } from './store';

export const DIAL_FORM = 'dial';

/** The number that is written, and the line that calls it. */
export function useDialing() {
  const { to, from } = useDialer();
  const { data: numbers } = useNumbers();
  const country = useMe().data?.workspace?.country;
  const busy = usePhone((s) => s.busy);
  const line = numbers?.find((n) => n.id === from) ?? numbers?.[0];
  const number = toE164(to, country);
  return { to, line, numbers, country, ready: !!number && !!line && !busy };
}

/** One field to look for somebody and to dial. */
export function DialField({ className = '' }: { className?: string }) {
  const t = useT();
  const list = useId();
  const { to, line, country, ready } = useDialing();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const search = useDeferredValue(to.trim());
  const { data: contacts = [], isPlaceholderData } = useContacts(open ? search : '');
  // A whole number needs no suggestion. The answer to other words is not one either: Enter would pick a stranger.
  const answered = !isPlaceholderData && search === to.trim();
  const found =
    open && answered && search.length > 1 && !toE164(to, country)
      ? contacts.flatMap((c) => c.phones.slice(0, 2).map((phone) => ({ c, phone }))).slice(0, 6)
      : [];
  const pick = (phone: string) => {
    useDialer.setState({ to: formatPhone(phone, country) });
    setOpen(false);
    setAt(-1);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) run(() => dial(line!.id, to).then(() => useDialer.setState({ to: '' })));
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
        placeholder={t('Name, company or number', 'Nom, entreprise ou numéro')}
        onChange={(e) => {
          useDialer.setState({ to: e.target.value });
          setOpen(true);
          setAt(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (to) useDialer.setState({ to: '' });
            else e.currentTarget.blur();
          }
          if (!found.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
          }
          // Enter first writes the number, where everybody can read it. The next one calls.
          if (e.key === 'Enter') {
            e.preventDefault();
            pick(found[Math.max(0, at)]!.phone);
          }
        }}
        className="num h-10 w-full text-ellipsis rounded-md border border-field bg-paper px-3 text-lg text-ink placeholder:text-soft max-lg:h-11"
      />
      <div
        id={list}
        role="listbox"
        aria-label={t('Contacts', 'Contacts')}
        hidden={!found.length}
        className="absolute left-0 top-full z-30 mt-1 w-full min-w-72 border border-field bg-paper text-ink"
      >
        {found.map(({ c, phone }, i) => (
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
            <span className="block truncate font-semibold">
              {`${c.firstName} ${c.lastName}`.trim() || c.company}
            </span>
            <span className="num block truncate text-sm text-soft">
              {formatPhone(phone, country)}
              {c.company && ` · ${c.company}`}
            </span>
          </div>
        ))}
      </div>
    </form>
  );
}
