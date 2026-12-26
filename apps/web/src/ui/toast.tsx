'use client';
import { create } from 'zustand';

type Toast = { id: number; text: string; tone: 'info' | 'error' };
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let next = 1;

export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = next++;
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, text, tone }] }));
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) })), 6000);
}

export function Toaster() {
  const list = useToasts((s) => s.list);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4"
    >
      {list.map((t) => (
        <p
          key={t.id}
          className={`max-w-md rounded-md px-4 py-2.5 font-medium shadow-lg ${
            t.tone === 'error' ? 'bg-end text-white' : 'bg-set text-on-set'
          }`}
        >
          {t.text}
        </p>
      ))}
    </div>
  );
}
