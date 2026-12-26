'use client';
import { usePreferences } from './preferences';

let context: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

type Speaker = AudioContext & { setSinkId?: (id: string) => Promise<void> };
/** Not every browser lets a page choose where it plays. */
export const canChooseOutput = () =>
  typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

/** Browsers keep pages silent until the first click. */
export function unlockSound() {
  if (!context) {
    context = new AudioContext();
    applyOutput();
  }
  if (context.state === 'suspended') void context.resume();
}
/** The ring can come out of the speakers while the conversation stays in the headset. */
export function applyOutput() {
  const { output } = usePreferences.getState();
  // A headset that was unplugged: ring on the usual output rather than nowhere.
  void (context as Speaker | null)?.setSinkId?.(output).catch(() => undefined);
}

function note(
  frequency: number,
  at: number,
  level: number,
  length: number,
  type: OscillatorType = 'triangle',
) {
  if (context?.state !== 'running') return;
  const start = context.currentTime + at;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  const peak = Math.max(0.0002, level * usePreferences.getState().volume * 1.25);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(context.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** Two quick double knocks, warm rather than shrill. */
export function burst() {
  for (const at of [0, 0.16, 0.5, 0.66]) {
    note(587.33, at, 0.16, 0.32);
    note(880, at, 0.08, 0.32);
  }
}
export function startRinging() {
  if (timer) return;
  unlockSound();
  burst();
  timer = setInterval(burst, 2200);
}
export function stopRinging() {
  if (timer) clearInterval(timer);
  timer = null;
}
/** Somebody else calls during a conversation: one soft knock, once. */
export function knock() {
  unlockSound();
  note(587.33, 0, 0.05, 0.2);
}
/** Down when the microphone goes off, up when it comes back: the state that people get wrong. */
export function tick(muted: boolean) {
  unlockSound();
  note(muted ? 520 : 390, 0, 0.05, 0.06, 'sine');
  note(muted ? 390 : 520, 0.07, 0.05, 0.06, 'sine');
}
