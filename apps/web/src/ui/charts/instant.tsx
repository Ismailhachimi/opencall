'use client';
import { useMemo } from 'react';
import { useWidth } from './frame';
import { heights, PITCH, speech, tracePath } from './trace';

/** A few seconds of a call around one instant. Several of them, one under the other, line up on this instant. */
export function Instant({
  peaks,
  fromMs,
  toMs,
  height = 48,
}: {
  peaks: readonly [readonly number[], readonly number[]];
  /** From the instant: negative is before. */
  fromMs: number;
  toMs: number;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const middle = height / 2;
  const [them, us] = useMemo(() => {
    const [a, b] = speech(peaks).map((side) => heights(side, Math.floor(width / PITCH)));
    return [tracePath(a!, middle, middle - 2, 'up'), tracePath(b!, middle, middle - 2, 'down')];
  }, [peaks, width, middle]);
  const instant = Math.round((-fromMs / (toMs - fromMs)) * width);
  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={height}>
          <path d={`M0 ${middle}H${width}`} className="stroke-field" />
          <path d={them} strokeWidth={2} className="stroke-them" />
          <path d={us} strokeWidth={2} className="stroke-us" />
          <path d={`M${instant} 0V${height}`} strokeWidth={2} className="stroke-ink" />
        </svg>
      )}
    </div>
  );
}
