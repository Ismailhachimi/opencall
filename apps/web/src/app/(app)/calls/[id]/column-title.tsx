import type { ReactNode } from 'react';

/** The first title of each column. All three stand on the same line, next to the search field. */
export const ColumnTitle = ({ children, note }: { children: ReactNode; note?: ReactNode }) => (
  <div className="flex min-h-8 items-center justify-between gap-4">
    <h2 className="text-md">{children}</h2>
    {note && <span className="text-sm text-soft">{note}</span>}
  </div>
);
