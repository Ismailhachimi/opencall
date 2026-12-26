'use client';

let context: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

/** Browsers keep pages silent until the first click. */
export function unlockSound() {
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
}

function burst() {
  if (context?.state !== 'running') return;
  const now = context.currentTime;
  const volume = context.createGain();
  volume.connect(context.destination);
  // Two quick double knocks, warm rather than shrill.
  for (const at of [0, 0.16, 0.5, 0.66]) {
    for (const [frequency, level] of [
      [587.33, 0.16],
      [880, 0.08],
    ] as const) {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = 'triangle';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(level, now + at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.32);
      osc.connect(gain).connect(volume);
      osc.start(now + at);
      osc.stop(now + at + 0.34);
    }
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

const KEYS: Record<string, [number, number]> = {
  '1': [697, 1209],
  '2': [697, 1336],
  '3': [697, 1477],
  '4': [770, 1209],
  '5': [770, 1336],
  '6': [770, 1477],
  '7': [852, 1209],
  '8': [852, 1336],
  '9': [852, 1477],
  '*': [941, 1209],
  '0': [941, 1336],
  '#': [941, 1477],
};
/** The sound of a telephone key. */
export function keyTone(key: string) {
  const pair = KEYS[key];
  if (!pair) return;
  unlockSound();
  const ctx = context!;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.05, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
  gain.connect(ctx.destination);
  for (const frequency of pair) {
    const osc = ctx.createOscillator();
    osc.frequency.value = frequency;
    osc.connect(gain);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  }
}
