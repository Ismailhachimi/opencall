import type { Moment } from '../../common/sound.js';

export interface TimedEvent {
  type: string;
  actorId: string | null;
  data: Record<string, unknown>;
  createdAt: Date;
}

/**
 * The moments when the two sides did not hear each other: on hold, and while colleagues talk before a transfer. Nobody
 * spoke to the other person then, so these moments are never turned into text.
 */
export function asides(events: TimedEvent[], startedAt: Date, durationMs: number): Moment[] {
  const out: Moment[] = [];
  let since: number | null = null;
  let blind = false;
  const at = (event: TimedEvent) =>
    Math.min(durationMs, Math.max(0, event.createdAt.getTime() - startedAt.getTime()));
  const close = (end: number) => {
    if (since !== null && end > since) out.push([since, end]);
    since = null;
  };
  for (const event of events) {
    if (event.type === 'hold') since ??= at(event);
    if (event.type === 'transfer.started') {
      since ??= at(event);
      blind = event.data.mode === 'blind';
    }
    if (event.type === 'resume' || event.type === 'transferred') close(at(event));
    // After a blind transfer nobody is left with the caller, who waits until somebody answers.
    if (event.type === 'transfer.cancelled' && !blind) close(at(event));
  }
  close(durationMs);
  return out;
}

/** Everybody on our side who spoke with the other person. */
export const speakers = (events: TimedEvent[]): Set<string> =>
  new Set(
    events.flatMap((e) =>
      ['started', 'answered', 'transferred'].includes(e.type) && e.actorId ? e.actorId : [],
    ),
  );
