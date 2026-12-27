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
}
/** Outside the component, which leaves the bar during a hold: the drawing goes on where it was. One call at a time. */
let drawn: { callId: string; samples: Sample[]; holds: [number, number][] } | null = null;
function drawingOf(callId: string) {
  if (drawn?.callId !== callId) drawn = { callId, samples: [], holds: [] };
  return drawn;
}

/**
 * The conversation as it happens: customer above the line, us below. It proves that the sound arrives.
 * A picture for the eye only: the state of the call is said in words beside it.
 */
export function Trace({ callId, height = 48 }: { callId: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const them = useRef<SVGPathElement>(null);
  const us = useRef<SVGPathElement>(null);
  const held = useRef<SVGPathElement>(null);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const middle = height / 2;

  useEffect(() => {
    const { samples, holds } = drawingOf(callId);
    const before = samples.at(-1)?.at;
    if (before && Date.now() - before > 5 * EVERY) holds.push([before, Date.now()]);
    const timer = setInterval(() => {
      const at = Date.now();
      samples.push({ at, ...levels() });
      while (at - samples[0]!.at > WINDOW) samples.shift();
      while (holds[0] && at - holds[0][1] > WINDOW) holds.shift();
    }, EVERY);
    return () => clearInterval(timer);
  }, [callId]);

  useEffect(() => {
    const count = Math.floor(width / PITCH);
    if (!count) return;
    // Bars are tied to the clock, not to the sample: they slide without changing their height.
    const slice = WINDOW / count;
    const { samples, holds } = drawingOf(callId);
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
      held.current?.setAttribute('d', holds.map(([a, b]) => `M${x(a) + PITCH} ${middle}H${x(b)}`).join(''));
      them.current?.setAttribute('d', tracePath(bars.them, middle, middle - 2, 'up'));
      us.current?.setAttribute('d', tracePath(bars.us, middle, middle - 2, 'down'));
    };
    draw();
    const timer = setInterval(draw, still ? 1000 : EVERY);
    return () => clearInterval(timer);
  }, [callId, width, middle, still]);

  return (
    <div ref={ref} aria-hidden className="min-w-0 flex-1" style={{ height }} data-testid="live-trace">
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={height}>
          <path d={`M0 ${middle}H${width}`} className="stroke-bar-line" />
          <path ref={held} strokeWidth={4} className="stroke-signal" data-testid="live-hold" />
          <path ref={them} strokeWidth={2} className="stroke-bar-them" />
          <path ref={us} strokeWidth={2} className="stroke-bar-us" />
        </svg>
      )}
    </div>
  );
}
