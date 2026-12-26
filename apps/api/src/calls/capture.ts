import type { CallCapture, Direction, RecordMode } from '@opencall/contracts';

/**
 * Whether a new call may be recorded, and how the person on the phone learns it. Pure, so that it is easy to test.
 * - `none`: never. - `play`: the notice is played before the phones ring. - `say`: our side says it, then confirms.
 */
export function planCapture(call: {
  mode: RecordMode;
  percent: number;
  /** Mode `all` without a written reason does not record. */
  reason: string | null;
  direction: Direction;
  /** The number has a notice to play. */
  hasNotice: boolean;
  /** This phone number refused before. */
  refusedBefore: boolean;
  /** From 0 to 99, drawn at random for each call. */
  draw: number;
}): 'none' | 'play' | 'say' {
  if (call.mode === 'off' || call.refusedBefore) return 'none';
  if (call.mode === 'manual') return 'say';
  if (call.mode === 'all' && !call.reason) return 'none';
  if (call.mode === 'sample' && call.draw >= call.percent) return 'none';
  if (call.direction === 'outbound') return 'say';
  return call.hasNotice ? 'play' : 'none';
}

interface Situation {
  capture: CallCapture;
  onHold: boolean;
  /** The person holding the call is never recorded. */
  neverRecord: boolean;
}

/**
 * What is true at this moment. `calls.capture` keeps what was decided; a hold or a transfer interrupts the
 * recording without changing the decision, so that it goes on by itself, or stays paused if somebody paused it.
 */
export function captureNow({ capture, onHold, neverRecord }: Situation): CallCapture {
  if (capture === 'refused') return 'refused';
  if (neverRecord) return 'none';
  return capture === 'recording' && onHold ? 'paused' : capture;
}

/** Must the recorder be running? Never while two colleagues talk before a transfer: the call is then on hold. */
export const shouldRecord = (s: Situation & { talking: boolean }) =>
  s.talking && captureNow(s) === 'recording';
