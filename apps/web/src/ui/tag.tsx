/** A word of the team, with the colour the team chose for it. */
export const Tag = ({ name, color }: { name: string; color: string }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border border-rule bg-paper px-1.5 text-xs text-ink">
    <span className="size-2 rounded-sm" style={{ background: color }} />
    {name}
  </span>
);
