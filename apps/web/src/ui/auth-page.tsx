import type { ReactNode } from 'react';
import { Logo } from './logo';

/** One form, on the page. The same frame as inside: a line of 64 px at the top, then the work. */
export function AuthPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh grid-rows-[4rem_1fr] bg-paper">
      <header className="flex items-center gap-3 border-b border-rule bg-sheet px-5">
        <Logo />
        <span className="text-xl font-semibold">OpenCall</span>
      </header>
      <main className="mx-auto w-full max-w-md px-6 pb-16 pt-10 sm:pt-24">
        <h1 className="text-2xl">{title}</h1>
        {intro && <div className="mt-2 text-md text-soft">{intro}</div>}
        <div className="mt-6 border-t border-ink pt-6">{children}</div>
      </main>
    </div>
  );
}
