/** What a team can choose from. A new tag takes the next one. */
export const TAG_COLORS = ['#b3261a', '#a86400', '#0b7440', '#1f5fa8', '#7a3fb0', '#5a645f'] as const;

/** A word of the team, with the colour the team chose for it. */
export const Tag = ({ name, color }: { name: string; color: string }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border border-rule bg-paper px-1.5 text-xs text-ink">
    <span className="size-2 rounded-sm" style={{ background: color }} />
    {name}
  </span>
);
