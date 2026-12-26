export const Tag = ({ name, color }: { name: string; color: string }) => (
  <span className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-paper px-1.5 py-0.5 text-xs font-medium text-ink">
    <span className="size-2 rounded-full" style={{ background: color }} />
    {name}
  </span>
);
