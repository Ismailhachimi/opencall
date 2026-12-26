'use client';
import { useSay } from '@/lib/errors';

/** Why something was refused, next to the control that asked. For a mutation with `meta: { shown: true }`. */
export function Refusal({ error }: { error: Error | null }) {
  const say = useSay();
  if (!error) return null;
  return (
    <p role="alert" className="font-semibold text-stop">
      {say(error)}
    </p>
  );
}
