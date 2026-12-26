'use client';
import { Copy, Search } from 'lucide-react';
import { type ComponentProps, type ReactNode, useState } from 'react';
import { useSay } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { Button, Check, Dialog, SearchField, Textarea } from '@/ui/kit';
import { toast } from '@/ui/toast';

/** One part of the settings: its name, one sentence that says where things stand, then the work. */
export function Page({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="max-w-[57rem] px-8 pb-20 pt-3.5 max-lg:px-4">
      <h1 className="text-xl">{title}</h1>
      {intro && <p className="mt-1 max-w-2xl text-md text-soft">{intro}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

/** The name of a group on the left, its fields on the right. */
export function Section({
  title,
  intro,
  children,
  id,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      className="grid gap-x-10 gap-y-4 border-t border-ink pb-10 pt-2.5 md:grid-cols-[13rem_minmax(0,1fr)]"
    >
      <div>
        <h2 className="text-md">{title}</h2>
        {intro && <div className="mt-1 text-sm text-soft">{intro}</div>}
      </div>
      <div className="grid min-w-0 content-start gap-5">{children}</div>
    </section>
  );
}

/** The name of a list and what adds to it, above the line where the rows begin. */
export function ListHead({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink pb-2">
      <h2 className="text-md">{title}</h2>
      {note && <span className="text-sm text-soft">{note}</span>}
      <div className="ml-auto flex gap-2">{children}</div>
    </div>
  );
}

/** Something to know before going on. `stop`: something does not work. */
export const Notice = ({
  tone = 'wait',
  children,
  ...props
}: { tone?: 'wait' | 'stop' | 'plain' } & ComponentProps<'div'>) => (
  <div
    {...props}
    className={`grid justify-items-start gap-2 px-3 py-2.5 ${{ wait: 'bg-wait-tint', stop: 'bg-stop-tint', plain: 'bg-sheet' }[tone]}`}
  >
    {children}
  </div>
);

/** Why something was refused, next to the control that asked. For a mutation with `meta: { shown: true }`. */
export function Refusal({ error }: { error: Error | null }) {
  const say = useSay();
  if (!error) return null;
  return (
    <p role="alert" className="font-semibold text-stop">
      {say(error)}
    </p>
  );
}

/** One choice among a few that each need a sentence. */
export function ModeRow({
  name,
  checked,
  onChange,
  disabled,
  title,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  title: string;
  children?: ReactNode;
}) {
  return (
    <label
      className={`flex items-start gap-3 border-b border-rule px-3 py-2.5 first:border-t ${
        checked ? 'bg-select' : disabled ? 'text-faint' : 'hover:bg-well'
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="mt-0.5 size-4 shrink-0"
      />
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {children && (
          <span className={`block text-sm ${disabled && !checked ? '' : 'text-soft'}`}>{children}</span>
        )}
      </span>
    </label>
  );
}

/** Asks once more before something that cannot be taken back. */
export function Confirm({
  open,
  onClose,
  title,
  children,
  action,
  onConfirm,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  action: string;
  onConfirm: () => void;
  busy?: boolean;
}) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="grid gap-5">
        {children && <div className="grid gap-2">{children}</div>}
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" busy={busy} onClick={onConfirm}>
            {action}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancel', 'Annuler')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** A text prepared for somebody to change, then to copy somewhere else. Nothing is saved here. */
export function CopyText({ label, text, rows = 8 }: { label: string; text: string; rows?: number }) {
  const t = useT();
  const [value, setValue] = useState(text);
  return (
    <div className="grid justify-items-start gap-2">
      <Textarea aria-label={label} rows={rows} value={value} onChange={(e) => setValue(e.target.value)} />
      <Button
        size="sm"
        variant="secondary"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          toast(t('Copied', 'Copié'));
        }}
      >
        <Copy size={16} /> {t('Copy this text', 'Copier ce texte')}
      </Button>
    </div>
  );
}

const MANY = 12;
/** Names to tick. Beyond a dozen, a field to find one, and the list scrolls in its place. */
export function Picker({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: { id: string; name: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const many = items.length > MANY;
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const shown = items.filter((i) => plain(i.name).includes(plain(search)));
  const chosen = items.filter((i) => value.includes(i.id)).length;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 flex w-full items-baseline justify-between gap-3">
        <span className="font-semibold">{label}</span>
        <span className="num text-sm text-soft">
          {t(`${chosen} of ${items.length}`, `${chosen} sur ${items.length}`)}
        </span>
      </legend>
      {many && (
        <span className="relative mb-1 block">
          <Search size={16} aria-hidden className="absolute left-2.5 top-2 max-lg:top-3.5" />
          <SearchField
            label={t('Find a name', 'Chercher un nom')}
            value={search}
            onChange={setSearch}
            // Enter would send the form around it.
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            className="pl-8!"
          />
        </span>
      )}
      <div
        className={`-mx-2 grid content-start sm:grid-cols-2 ${many ? 'focus-inset h-56 overflow-y-auto border-y border-rule' : ''}`}
      >
        {shown.map((i) => (
          <Check
            key={i.id}
            checked={value.includes(i.id)}
            onChange={(on) => onChange(on ? [...value, i.id] : value.filter((x) => x !== i.id))}
          >
            <span className="min-w-0 break-words">{i.name}</span>
          </Check>
        ))}
        {!shown.length && (
          <p className="px-2 py-1.5 text-soft">{t('Nobody has this name.', 'Personne ne porte ce nom.')}</p>
        )}
      </div>
    </fieldset>
  );
}
