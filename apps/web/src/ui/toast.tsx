'use client';
import { create } from 'zustand';
import { inFrench } from '@/lib/errors';

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
  /** What can be done about it, such as going back. */
  action?: { label: string; act: () => void };
}
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
const drop = (id: number) => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) }));
let next = 1;

export function toast(text: string, tone: Toast['tone'] = 'info', action?: Toast['action']) {
  const id = next++;
  // Errors come from the API, in English.
  const said = tone === 'error' && document.documentElement.lang === 'fr' ? inFrench(text) : text;
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, text: said, tone, action }] }));
  // Time to read, then to decide.
  setTimeout(() => drop(id), action ? 10_000 : 6000);
}

export function Toaster() {
  const list = useToasts((s) => s.list);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4 max-lg:bottom-20"
    >
      {list.map(({ id, text, tone, action }) => (
        <p
          key={id}
          className={`flex max-w-md items-center gap-4 rounded-md border px-4 py-2 font-semibold ${
            tone === 'error' ? 'border-stop bg-stop-tint text-stop' : 'border-ink bg-ink text-paper'
          }`}
        >
          {text}
          {action && (
            <button
              type="button"
              onClick={() => {
                drop(id);
                action.act();
              }}
              className="pointer-events-auto underline underline-offset-4 [--focus:var(--paper)] max-lg:min-h-11"
            >
              {action.label}
            </button>
          )}
        </p>
      ))}
    </div>
  );
}
