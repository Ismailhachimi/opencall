import type { CallDetailView } from '@opencall/contracts';

/** Why nothing can be heard on the page of a call. Null: there is something to hear. */
export type Silence =
  | 'live'
  | 'never_answered'
  | 'not_recorded'
  | 'not_told'
  | 'refused'
  | 'preparing'
  | 'failed'
  | 'deleted'
  | 'reserved';

export function silenceOf(
  call: Pick<CallDetailView, 'endedAt' | 'answeredAt' | 'capture' | 'hasRecording' | 'recordings'>,
): Silence | null {
  const has = (status: string) => call.recordings.some((r) => r.status === status);
  if (has('ready')) return null;
  if (!call.endedAt) return 'live';
  if (has('recording')) return 'preparing';
  if (call.capture === 'refused') return 'refused';
  if (has('failed')) return 'failed';
  if (call.hasRecording) return 'reserved';
  if (!call.answeredAt) return 'never_answered';
  if (call.capture === 'none') return 'not_recorded';
  // Recording was allowed, but the other person was never told, so it never began.
  if (call.capture === 'eligible') return 'not_told';
  return 'deleted';
}
