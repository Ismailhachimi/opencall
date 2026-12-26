'use client';
import { create } from 'zustand';
import { inFrench } from '@/lib/errors';

type Toast = { id: number; text: string; tone: 'info' | 'error' };
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let next = 1;

export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = next++;
  // Errors come from the API, in English.
  const said = tone === 'error' && document.documentElement.lang === 'fr' ? inFrench(text) : text;
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, text: said, tone }] }));
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) })), 6000);
}

export function Toaster() {
  const list = useToasts((s) => s.list);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4 max-lg:bottom-20"
    >
      {list.map((t) => (
        <p
          key={t.id}
          className={`max-w-md rounded-md border px-4 py-2 font-semibold ${
            t.tone === 'error' ? 'border-stop bg-stop-tint text-stop' : 'border-ink bg-ink text-paper'
          }`}
        >
          {t.text}
        </p>
      ))}
    </div>
  );
}
