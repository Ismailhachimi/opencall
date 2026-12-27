import type { CallCapture, Direction, RecordMode } from '@opencall/contracts';

/**
 * Whether a new call may be recorded, and how the person on the phone learns it. Pure, so that it is easy to test.
 * - `none`: never. - `play`: the notice is played before the phones ring. - `say`: our side says it, then confirms.
 */
export function planCapture(call: {
  mode: RecordMode;
  percent: number;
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
  if (call.mode === 'sample' && call.draw >= call.percent) return 'none';
  if (call.direction === 'outbound') return 'say';
  return call.hasNotice ? 'play' : 'none';
}

interface Situation {
  capture: CallCapture;
  /** The person holding the call is never recorded. */
  neverRecord: boolean;
}

/**
 * What people read. `calls.capture` keeps what was decided. A hold does not change it: the recording of the call goes
 * on, with the time and the music of the hold. `paused` only means that somebody paused it.
 */
export function captureNow({ capture, neverRecord }: Situation): CallCapture {
  if (capture === 'refused') return 'refused';
  return neverRecord ? 'none' : capture;
}

/**
 * Must the recorder be running? Never on hold, where people do not know that they are heard, nor while two colleagues
 * talk before a transfer: the call is then on hold too.
 */
export const shouldRecord = (s: Situation & { onHold: boolean; talking: boolean }) =>
  s.talking && !s.onHold && captureNow(s) === 'recording';
