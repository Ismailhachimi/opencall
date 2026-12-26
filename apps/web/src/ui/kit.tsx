'use client';
import { ChevronDown, X } from 'lucide-react';
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/lib/i18n';

// ---------------------------------------------------------------- Buttons

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'go' | 'end';
const VARIANTS: Record<Variant, string> = {
  primary: 'border border-ink bg-ink text-paper enabled:hover:border-soft enabled:hover:bg-soft',
  secondary: 'border border-field bg-paper text-ink enabled:hover:bg-well',
  ghost: 'border border-transparent text-ink enabled:hover:bg-well',
  danger: 'border border-stop bg-paper text-stop enabled:hover:bg-stop-tint',
  /** Only to answer or to call. */
  go: 'border border-go bg-go text-white',
  /** Only to hang up or to decline. */
  end: 'border border-end bg-end text-white',
};
/** Unavailable means dimmed, never removed. */
const DIMMED = 'disabled:border-rule disabled:bg-well disabled:text-faint';

export function Button({
  variant = 'primary',
  size = 'md',
  busy,
  className = '',
  ...props
}: ComponentProps<'button'> & { variant?: Variant; size?: 'sm' | 'md'; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      aria-busy={busy}
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold max-lg:h-11 max-lg:px-4 ${
        size === 'sm' ? 'h-7 px-2.5 text-sm' : 'h-8 px-3'
      } ${VARIANTS[variant]} ${DIMMED} ${className}`}
    />
  );
}

export function IconButton({
  label,
  shortcut,
  className = '',
  ...props
}: ComponentProps<'button'> & { label: string; shortcut?: string }) {
  return (
    <Tooltip label={label} shortcut={shortcut}>
      <button
        type="button"
        aria-label={label}
        {...props}
        className={`grid size-8 shrink-0 place-items-center rounded-md hover:bg-well disabled:text-faint max-lg:size-11 ${className}`}
      />
    </Tooltip>
  );
}

/** Says what a control does, with its key. Shown on hover and on keyboard focus. The control keeps its own name. */
export function Tooltip({
  label,
  shortcut,
  children,
}: {
  label: ReactNode;
  shortcut?: string;
  children: ReactNode;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);
  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const box = anchor.current?.firstElementChild?.getBoundingClientRect();
    const own = tip.current;
    if (!open || !box || !own) return;
    const left = box.left + box.width / 2 - own.offsetWidth / 2;
    own.style.left = `${Math.max(8, Math.min(left, window.innerWidth - own.offsetWidth - 8))}px`;
    const below = box.bottom + 6;
    own.style.top = `${below + own.offsetHeight > window.innerHeight ? box.top - own.offsetHeight - 6 : below}px`;
    const close = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only watches the control inside it */}
      <span
        ref={anchor}
        className="contents"
        onPointerOver={(e) => e.pointerType === 'mouse' && !open && show(500)}
        onPointerOut={(e) => !anchor.current?.contains(e.relatedTarget as Node) && hide()}
        onPointerDown={hide}
        onFocus={(e) => e.target.matches(':focus-visible') && show(0)}
        onBlur={hide}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <span
            ref={tip}
            role="tooltip"
            className="pointer-events-none fixed left-0 top-0 z-50 flex max-w-72 items-center gap-2 rounded-md bg-ink px-2 py-1 text-sm text-paper"
          >
            {label}
            {shortcut && <Shortcut keys={shortcut} />}
          </span>,
          document.body,
        )}
    </>
  );
}
export const Shortcut = ({ keys }: { keys: string }) => (
  <kbd className="rounded-sm border border-current px-1 font-sans text-xs font-semibold">{keys}</kbd>
);

// ---------------------------------------------------------------- Fields

const FIELD =
  'w-full rounded-md border border-field bg-paper px-2.5 text-ink placeholder:text-soft focus-visible:outline-offset-0 disabled:bg-well disabled:text-faint max-lg:text-lg';

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid content-start gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children(id)}
      {error && (
        <p role="alert" className="text-sm text-stop">
          {error}
        </p>
      )}
      {hint && <p className="text-sm text-soft">{hint}</p>}
    </div>
  );
}
export const Input = ({ className = '', ...props }: ComponentProps<'input'>) => (
  <input {...props} className={`${FIELD} h-8 max-lg:h-11 ${className}`} />
);
export const Textarea = ({ className = '', ...props }: ComponentProps<'textarea'>) => (
  <textarea {...props} className={`${FIELD} py-1.5 ${className}`} />
);
/** `className` goes to the frame: it is where a width belongs. */
export const Select = ({ className = '', ...props }: ComponentProps<'select'>) => (
  <span className={`relative block w-full ${className}`}>
    <select {...props} className={`${FIELD} h-8 appearance-none truncate pr-8 max-lg:h-11`} />
    <ChevronDown
      size={16}
      aria-hidden
      className="pointer-events-none absolute right-2 top-2 max-lg:top-3.5"
    />
  </span>
);
/** One line to look for something. Escape empties it, then leaves it. */
export function SearchField({
  value,
  onChange,
  label,
  className = '',
  ...props
}: Omit<ComponentProps<'input'>, 'onChange' | 'value'> & {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <input
      type="search"
      placeholder={label}
      aria-label={label}
      autoComplete="off"
      {...props}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        props.onKeyDown?.(e);
        if (e.key !== 'Escape') return;
        if (value) {
          e.stopPropagation();
          onChange('');
        } else e.currentTarget.blur();
      }}
      className={`${FIELD} h-8 max-lg:h-11 ${className}`}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  /** When it is disabled, the reason comes first. */
  hint?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex items-start justify-between gap-6 max-lg:min-h-11">
      <span>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-soft">{hint}</span>}
      </span>
      <Toggle id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
/** The switch alone, for a place that already has its words. */
export const Toggle = ({ className = '', ...props }: ComponentProps<'input'>) => (
  <input
    type="checkbox"
    role="switch"
    {...props}
    className={`relative h-5 w-9 shrink-0 appearance-none rounded-md border border-field bg-paper before:absolute before:left-0.5 before:top-0.5 before:size-3.5 before:rounded-sm before:bg-field checked:border-ink checked:bg-ink checked:before:left-auto checked:before:right-0.5 checked:before:bg-paper disabled:border-rule disabled:bg-well ${className}`}
  />
);

export function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-8 items-center gap-2.5 rounded-md px-2 hover:bg-well max-lg:min-h-11">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 shrink-0"
      />
      {children}
    </label>
  );
}

// ---------------------------------------------------------------- Choices

/** Moves the focus between the buttons of a group with the arrows, Home and End. */
export function moveInGroup(e: KeyboardEvent<HTMLElement>, selector: string) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const to = {
    ArrowRight: at + 1,
    ArrowDown: at + 1,
    ArrowLeft: at - 1,
    ArrowUp: at - 1,
    Home: 0,
    End: items.length - 1,
  }[e.key];
  if (to === undefined || at < 0) return;
  e.preventDefault();
  items[(to + items.length) % items.length]?.focus();
}

export function Tabs<K extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: K;
  onChange: (key: K) => void;
  items: readonly { key: K; label: string; count?: number }[];
  label: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => moveInGroup(e, '[role=tab]')}
      className="focus-inset flex min-w-0 overflow-x-auto [scrollbar-width:none]"
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          tabIndex={value === item.key ? 0 : -1}
          onClick={() => onChange(item.key)}
          className={tab(value === item.key)}
        >
          {item.label}
          {!!item.count && <span className="num font-normal">{item.count}</span>}
        </button>
      ))}
    </div>
  );
}
/** The look of a tab, also for links that act like tabs. */
export const tab = (current: boolean) =>
  `flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2 font-semibold ${
    current ? 'border-ink text-ink' : 'border-transparent text-soft hover:text-ink'
  }`;

/** A few values side by side, one chosen. */
export function Choice<K extends string | number>({
  value,
  onChange,
  items,
  label,
}: {
  value: K;
  onChange: (key: K) => void;
  items: readonly { key: K; label: string }[];
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="focus-inset flex rounded-md border border-field bg-paper">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={value === item.key}
          onClick={() => onChange(item.key)}
          className={`h-7.5 border-l border-field px-3 text-sm font-semibold first:border-l-0 max-lg:h-10.5 ${
            value === item.key ? 'bg-ink text-paper [--focus:var(--paper)]' : 'hover:bg-well'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Layers

export function Dialog({
  open,
  onClose,
  title,
  children,
  large,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  large?: boolean;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) {
      dialog.showModal();
      // Otherwise the focus lands on the button that closes.
      dialog.querySelector<HTMLElement>('[data-first]')?.focus();
    }
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Also fires, a moment later, when we close it ourselves, maybe once it is open again: only report what the user did.
      onClose={(e) => open && !e.currentTarget.open && onClose()}
      onClick={(e) => e.target === ref.current && onClose()}
      onKeyDown={() => {}}
      className={`max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] rounded-md border border-field bg-paper text-ink ${large ? 'max-w-2xl' : 'max-w-md'}`}
    >
      {open && (
        <div className="px-6 pb-6">
          <div className="sticky top-0 z-10 -mx-6 mb-4 flex items-center justify-between gap-4 border-b border-ink bg-paper py-2 pl-6 pr-3">
            <h2 id={titleId} className="text-lg">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close', 'Fermer')}
              className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-well max-lg:size-11"
            >
              <X size={16} />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/**
 * Opens under a control, which stays where it is. Place it with `className`, inside a `relative` parent.
 * Takes the focus when it opens and gives it back when it closes. Escape or a click outside closes it.
 */
export function Panel({
  label,
  onClose,
  className = '',
  children,
}: {
  label: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const panel = ref.current!;
    if (!panel.contains(before)) {
      (panel.querySelector<HTMLElement>('input, button:not(:disabled), select, a') ?? panel).focus();
    }
    // The control that opened it closes it itself.
    const outside = (e: PointerEvent) => {
      const target = e.target as Element;
      if (!panel.contains(target) && !target.closest('[aria-expanded=true]')) close.current();
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      if (document.activeElement === document.body) before?.focus();
    };
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
      className={`absolute z-30 border border-field outline-none bg-paper text-ink [--focus:var(--ink)] [--focus-offset:2px] ${className}`}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- Reading

const PRESENCE = {
  available: 'bg-live',
  /** The person is talking: it is happening now. */
  on_call: 'bg-signal outline outline-ink',
  /** Soon free. */
  after_call: 'border-2 border-live',
  away: 'bg-wait',
  offline: 'bg-field',
} as const;
/** Always next to the word that it stands for. */
export const PresenceDot = ({ presence }: { presence: keyof typeof PRESENCE }) => (
  <span aria-hidden className={`inline-block size-2 shrink-0 rounded-full ${PRESENCE[presence]}`} />
);

/** A line opens the section. In a list, `under` puts the line below the title, where the rows begin. */
export function SectionTitle({
  children,
  note,
  under,
  level: Heading = 'h2',
  className = '',
}: {
  children: ReactNode;
  note?: ReactNode;
  under?: boolean;
  level?: 'h2' | 'h3';
  className?: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-baseline justify-between gap-x-4 border-ink ${under ? 'border-b pb-1.5' : 'border-t pt-2.5'} ${className}`}
    >
      <Heading className="text-md">{children}</Heading>
      {note && <span className="text-sm text-soft">{note}</span>}
    </div>
  );
}

export interface Column<Row> {
  key: string;
  label: string;
  /** Figures are aligned to the right. */
  figure?: boolean;
  cell: (row: Row) => ReactNode;
}
export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  /** Read aloud, and not drawn: the title of the section already says it. */
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row, index: number) => string;
}) {
  const align = (c: Column<Row>) => (c.figure ? 'num text-right' : 'text-left');
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-ink">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`h-8 whitespace-nowrap pr-4 text-sm font-semibold last:pr-0 ${align(c)}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={rowKey(row, i)} className="border-b border-rule">
              {columns.map((c, first) => (
                <td
                  key={c.key}
                  className={`h-9 pr-4 last:pr-0 ${first === 0 ? 'font-semibold' : ''} ${align(c)}`}
                >
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Says what will appear here, and how. */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid content-start justify-items-start gap-2 px-6 py-10 max-lg:px-4">
      <p className="text-md font-semibold">{title}</p>
      {children && <div className="max-w-md text-soft">{children}</div>}
    </div>
  );
}
/** Something did not arrive. Says so, and offers to ask again. */
export function Failure({ onRetry }: { onRetry?: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="grid content-start justify-items-start gap-3 px-6 py-10 max-lg:px-4">
      <p className="font-semibold">{t('This did not load.', 'Le chargement n’a pas abouti.')}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {t('Try again', 'Réessayer')}
        </Button>
      )}
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-rule bg-paper px-6 py-3 max-lg:px-4">
      <h1 className="text-xl">{title}</h1>
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:not-empty:grow">{children}</div>
    </header>
  );
}

/** The shape of what is coming. Still: nothing here pretends to move. */
export function Skeleton({ rows = 3, className = 'p-6' }: { rows?: number; className?: string }) {
  const t = useT();
  return (
    <div aria-busy className={`grid gap-3 ${className}`}>
      <span className="sr-only">{t('Loading…', 'Chargement…')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden className="h-4 bg-well" style={{ width: `${[70, 90, 55][i % 3]}%` }} />
      ))}
    </div>
  );
}
export const Loading = () => <Skeleton />;
