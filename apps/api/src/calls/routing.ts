import type { RingStrategy } from '@opencall/contracts';

export interface Candidate {
  id: string;
  lastCallAt: Date | null;
}

const STEP_SEC = 15;

/**
 * Who should ring now, and for how long. Pure, so that it is easy to test.
 * - `all`: everyone who has not been rung yet, until the deadline.
 * - `longest_idle`: one person at a time, the one who has waited longest since their last call.
 */
export function pickRings(
  strategy: RingStrategy,
  free: Candidate[],
  alreadyRung: Set<string>,
  someoneRinging: boolean,
  now: Date,
  deadline: Date,
): { memberIds: string[]; expiresAt: Date } {
  const fresh = free.filter((c) => !alreadyRung.has(c.id));
  if (strategy === 'all') return { memberIds: fresh.map((c) => c.id), expiresAt: deadline };
  if (someoneRinging) return { memberIds: [], expiresAt: deadline };
  const next = fresh.sort((a, b) => (a.lastCallAt?.getTime() ?? 0) - (b.lastCallAt?.getTime() ?? 0))[0];
  const stepEnd = new Date(now.getTime() + STEP_SEC * 1000);
  return { memberIds: next ? [next.id] : [], expiresAt: stepEnd < deadline ? stepEnd : deadline };
}
