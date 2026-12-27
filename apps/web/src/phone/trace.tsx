'use client';
import { useEffect, useRef } from 'react';
import { useMedia } from '@/lib/media';
import { useWidth } from '@/ui/charts';
import { PITCH, tracePath } from '@/ui/charts/trace';
import { levels } from './store';

/** What the trace shows: the last two minutes. */
const WINDOW = 120_000;
const EVERY = 100;
interface Sample {
  at: number;
  them: number;
  us: number;
  held: boolean;
  recorded: boolean;
}
/** Outside the component: the drawing goes on where it was if the bar is drawn again. One call at a time. */
let drawn: { callId: string; samples: Sample[] } | null = null;
function samplesOf(callId: string) {
  if (drawn?.callId !== callId) drawn = { callId, samples: [] };
  return drawn.samples;
}

/** From when to when it was so. */
function runs(samples: Sample[], of: 'held' | 'recorded') {
  const found: [number, number][] = [];
  samples.forEach((s, i) => {
    if (!s[of]) return;
    if (samples[i - 1]?.[of]) found.at(-1)![1] = s.at;
    else found.push([s.at, s.at]);
  });
  return found;
}

/**
 * The conversation as it happens: customer above the line, us below. It proves that the sound arrives. A hold is
 * yellow. The red line at the bottom runs under all that goes into the recording: before it, nothing was recorded.
 * A picture for the eye only: the state of the call is said in words beside it.
 */
export function Trace({
  callId,
  held,
  recorded,
  height = 48,
  className = '',
}: {
  callId: string;
  held: boolean;
  recorded: boolean;
  height?: number;
  className?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const them = useRef<SVGPathElement>(null);
  const us = useRef<SVGPathElement>(null);
  const hold = useRef<SVGPathElement>(null);
  const tape = useRef<SVGPathElement>(null);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const middle = height / 2;
  const tallest = middle - 5;

  useEffect(() => {
    const samples = samplesOf(callId);
    const timer = setInterval(() => {
      const at = Date.now();
      // On hold nobody hears the other: a bar would say the opposite.
      samples.push({ at, held, recorded, ...(held ? { them: 0, us: 0 } : levels()) });
      while (at - samples[0]!.at > WINDOW) samples.shift();
    }, EVERY);
    return () => clearInterval(timer);
  }, [callId, held, recorded]);

  useEffect(() => {
    const count = Math.floor(width / PITCH);
    if (!count) return;
    // Bars are tied to the clock, not to the sample: they slide without changing their height.
    const slice = WINDOW / count;
    const samples = samplesOf(callId);
    const draw = () => {
      const last = Math.floor(Date.now() / slice);
      const bars = { them: new Array<number>(count).fill(0), us: new Array<number>(count).fill(0) };
      for (const s of samples) {
        const i = Math.floor(s.at / slice) - last + count - 1;
        if (i < 0 || i >= count) continue;
        bars.them[i] = Math.max(bars.them[i]!, s.them);
        bars.us[i] = Math.max(bars.us[i]!, s.us);
      }
      const x = (at: number) => Math.max(0, (Math.floor(at / slice) - last + count - 1) * PITCH);
      const line = (of: 'held' | 'recorded', y: number) =>
        runs(samples, of)
          .map(([a, b]) => `M${x(a)} ${y}H${x(b) + PITCH}`)
          .join('');
      hold.current?.setAttribute('d', line('held', middle));
      tape.current?.setAttribute('d', line('recorded', height - 1));
      them.current?.setAttribute('d', tracePath(bars.them, middle, tallest, 'up'));
      us.current?.setAttribute('d', tracePath(bars.us, middle, tallest, 'down'));
    };
    draw();
    const timer = setInterval(draw, still ? 1000 : EVERY);
    return () => clearInterval(timer);
  }, [callId, width, height, middle, tallest, still]);

  return (
    <div
      ref={ref}
      aria-hidden
      className={`min-w-0 flex-1 ${className}`}
      style={{ height }}
      data-testid="live-trace"
    >
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={height}>
          <path d={`M0 ${middle}H${width}`} className="stroke-bar-line" />
          <path ref={hold} strokeWidth={4} className="stroke-signal" data-testid="live-hold" />
          <path ref={tape} strokeWidth={2} className="stroke-bar-rec" data-testid="live-tape" />
          <path ref={them} strokeWidth={2} className="stroke-bar-them" />
          <path ref={us} strokeWidth={2} className="stroke-bar-us" />
        </svg>
      )}
    </div>
  );
}
