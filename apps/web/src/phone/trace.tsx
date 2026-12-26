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

/**
 * The conversation as it happens: customer above the line, us below. It proves that the sound arrives.
 * A picture for the eye only: the state of the call is said in words beside it.
 */
export function Trace({ height = 48 }: { height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const samples = useRef<Sample[]>([]);
  const them = useRef<SVGPathElement>(null);
  const us = useRef<SVGPathElement>(null);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const middle = height / 2;

  useEffect(() => {
    const timer = setInterval(() => {
      const at = Date.now();
      samples.current.push({ at, ...levels() });
      while (at - samples.current[0]!.at > WINDOW) samples.current.shift();
    }, EVERY);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const count = Math.floor(width / PITCH);
    if (!count) return;
    // Bars are tied to the clock, not to the sample: they slide without changing their height.
    const slice = WINDOW / count;
    const draw = () => {
      const last = Math.floor(Date.now() / slice);
      const bars = { them: new Array<number>(count).fill(0), us: new Array<number>(count).fill(0) };
      for (const s of samples.current) {
        const i = Math.floor(s.at / slice) - last + count - 1;
        if (i < 0 || i >= count) continue;
        bars.them[i] = Math.max(bars.them[i]!, s.them);
        bars.us[i] = Math.max(bars.us[i]!, s.us);
      }
      them.current?.setAttribute('d', tracePath(bars.them, middle, middle - 2, 'up'));
      us.current?.setAttribute('d', tracePath(bars.us, middle, middle - 2, 'down'));
    };
    draw();
    const timer = setInterval(draw, still ? 1000 : EVERY);
    return () => clearInterval(timer);
  }, [width, middle, still]);

  return (
    <div ref={ref} aria-hidden className="min-w-0 flex-1" style={{ height }} data-testid="live-trace">
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={height}>
          <path d={`M0 ${middle}H${width}`} className="stroke-bar-line" />
          <path ref={them} strokeWidth={2} className="stroke-bar-them" />
          <path ref={us} strokeWidth={2} className="stroke-bar-us" />
        </svg>
      )}
    </div>
  );
}
