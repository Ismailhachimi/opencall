'use client';
import { type ComponentProps, type ReactNode, useEffect, useId, useRef } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-paper hover:opacity-85',
  secondary: 'border border-field bg-paper text-ink hover:bg-sheet',
  ghost: 'text-ink hover:bg-rule/60',
  danger: 'border border-stop text-stop hover:bg-stop-tint',
};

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
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold transition-[opacity,background-color] disabled:cursor-not-allowed disabled:opacity-45 ${
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4'
      } ${VARIANTS[variant]} ${className}`}
    />
  );
}

export function IconButton({
  label,
  className = '',
  ...props
}: ComponentProps<'button'> & { label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...props}
      className={`grid size-9 shrink-0 place-items-center rounded-md hover:bg-rule/60 disabled:opacity-40 ${className}`}
    />
  );
}

const FIELD =
  'w-full rounded-md border border-field bg-paper px-3 text-ink placeholder:text-soft focus-visible:outline-offset-0 disabled:opacity-50';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-sm text-soft">{hint}</p>}
    </div>
  );
}
export const Input = ({ className = '', ...props }: ComponentProps<'input'>) => (
  <input {...props} className={`${FIELD} h-10 ${className}`} />
);
export const Textarea = ({ className = '', ...props }: ComponentProps<'textarea'>) => (
  <textarea {...props} className={`${FIELD} py-2 ${className}`} />
);
export const Select = ({ className = '', ...props }: ComponentProps<'select'>) => (
  <select {...props} className={`${FIELD} h-10 pr-8 ${className}`} />
);

export function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex items-start justify-between gap-6">
      <span>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-soft">{hint}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="relative mt-0.5 h-6 w-11 shrink-0 appearance-none rounded-full bg-field transition-colors before:absolute before:left-0.5 before:top-0.5 before:size-5 before:rounded-full before:bg-white before:transition-transform checked:bg-go checked:before:translate-x-5"
      />
    </label>
  );
}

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
    <label className="flex min-h-9 items-center gap-2.5 rounded-md px-2 hover:bg-sheet">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-ink"
      />
      {children}
    </label>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Also fires, a moment later, when we close it ourselves: only report what the user did.
      onClose={() => open && onClose()}
      onClick={(e) => e.target === ref.current && onClose()}
      onKeyDown={() => {}}
      className={`w-[calc(100vw-2rem)] rounded-lg bg-paper text-ink ${wide ? 'max-w-2xl' : 'max-w-md'}`}
    >
      {open && (
        <div className="p-6">
          <h2 id={titleId} className="mb-5 text-xl">
            {title}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

const PRESENCE = { available: 'bg-go', away: 'bg-wait', on_call: 'bg-end', offline: 'bg-field' } as const;
export const PresenceDot = ({ presence }: { presence: keyof typeof PRESENCE }) => (
  <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full ${PRESENCE[presence]}`} />
);

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid justify-items-start gap-3 px-6 py-14">
      <p className="wide text-lg font-bold">{title}</p>
      <div className="max-w-md text-soft">{children}</div>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex min-h-18 flex-wrap items-center justify-between gap-3 border-b border-rule bg-paper px-6 py-3">
      <h1 className="text-2xl">{title}</h1>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </header>
  );
}

export function Loading() {
  return (
    <div aria-busy className="grid gap-3 p-6">
      {[70, 90, 55].map((w) => (
        <div key={w} className="h-5 animate-pulse rounded-sm bg-rule" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
