import type { ReactNode } from 'react';

/** The cover of the directory, with a form on it. */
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
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col justify-between bg-cover px-8 py-8 text-on-cover lg:px-14 lg:py-12">
        <p className="wide text-2xl font-extrabold tracking-tight">OpenCall</p>
        <div aria-hidden className="my-10 hidden w-fit grid-cols-3 gap-[2.6vw] lg:grid">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => (
            <span
              key={k}
              className="wide grid w-[1.1em] place-items-center text-[5.4vw] font-extrabold leading-none"
            >
              {k}
            </span>
          ))}
        </div>
        <span />
      </div>
      <div className="flex items-start bg-paper px-8 py-10 lg:items-center lg:px-16">
        <div className="w-full max-w-sm">
          <h1 className="text-3xl">{title}</h1>
          {intro && <div className="mt-2 text-soft">{intro}</div>}
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </main>
  );
}
