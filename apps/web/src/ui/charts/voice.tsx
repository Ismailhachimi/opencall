'use client';
import type { RecordingBreak } from '@opencall/contracts';
import { type KeyboardEvent, type PointerEvent, useMemo } from 'react';
import { clock, duration } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useWidth } from './frame';
import { heights, PITCH, speech, tracePath } from './trace';

export interface Chapter {
  title: string;
  atMs: number;
}
export interface Marker {
  id: string;
  /** Written in the square: one or two characters. */
  number: number | string;
  /** Read aloud: what is at this place. */
  label: string;
  atMs: number;
}

/**
 * Who spoke, and when. The customer is above the line and we are below. Where nobody spoke the line is bare.
 * It is also the slider of the player.
 */
export function Voice({
  peaks,
  separated,
  durationMs,
  positionMs,
  onSeek,
  chapters = [],
  markers = [],
  onMarker,
  cuts = [],
  breaks = [],
  alone = false,
  height = 96,
}: {
  /** Loudness, 0 to 100, in decibels, at regular intervals: [them, us]. Null: not measured, the line stays bare. */
  peaks: readonly [readonly number[], readonly number[]] | null;
  /** False when the two voices are in one track: one grey shape, and no claim about who speaks. */
  separated: boolean;
  durationMs: number;
  positionMs: number;
  onSeek: (ms: number) => void;
  chapters?: Chapter[];
  markers?: Marker[];
  onMarker?: (id: string) => void;
  /** Where one recording ends and the next one begins. */
  cuts?: number[];
  /** Holds and pauses. */
  breaks?: RecordingBreak[];
  /** Only the customer speaks, as in a voicemail. */
  alone?: boolean;
  height?: number;
}) {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const head = chapters.length ? 24 : 0;
  const full = height + head;
  const middle = head + height / 2;
  const x = (ms: number) => (durationMs ? (Math.min(durationMs, Math.max(0, ms)) / durationMs) * width : 0);
  const paths = useMemo(() => {
    const count = Math.floor(width / PITCH);
    if (!peaks || !count) return null;
    const [them, us] = speech(peaks).map((voice) => heights(voice, count)) as [number[], number[]];
    const half = height / 2 - 2;
    if (separated)
      return { them: tracePath(them, middle, half, 'up'), us: tracePath(us, middle, half, 'down') };
    const both = Array.from({ length: count }, (_, i) => Math.max(them[i] ?? 0, us[i] ?? 0));
    return { mixed: tracePath(both, middle, half, 'both') };
  }, [peaks, separated, width, height, middle]);

  const placed = useMemo(() => {
    const lefts = new Map<string, number>();
    let free = 0;
    const at = (ms: number) => (durationMs ? (Math.min(durationMs, ms) / durationMs) * width : 0);
    // Squares side by side: the second one never hides the first.
    for (const m of [...markers].sort((a, b) => a.atMs - b.atMs)) {
      const left = Math.max(free, at(m.atMs) - 10);
      lefts.set(m.id, left);
      free = left + 22;
    }
    let limit = width - 20;
    for (const [id, left] of [...lefts].reverse()) {
      lefts.set(id, Math.min(left, limit));
      limit = Math.min(left, limit) - 22;
    }
    return lefts;
  }, [markers, durationMs, width]);

  const seekTo = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onSeek(Math.round(((e.clientX - box.left) / box.width) * durationMs));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = {
      ArrowRight: positionMs + 5000,
      ArrowUp: positionMs + 5000,
      ArrowLeft: positionMs - 5000,
      ArrowDown: positionMs - 5000,
      PageUp: positionMs + 30_000,
      PageDown: positionMs - 30_000,
      Home: 0,
      End: durationMs,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onSeek(Math.min(durationMs, Math.max(0, to)));
  };

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height: full }}>
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={full} className="absolute inset-0">
          {chapters.map((c) => (
            <path key={c.atMs} d={`M${Math.round(x(c.atMs)) + 0.5} 0V${full}`} className="stroke-rule" />
          ))}
          <path d={`M0 ${middle}H${width}`} className="stroke-field" />
          {breaks.map((b) => (
            <rect
              key={b.fromMs}
              x={x(b.fromMs)}
              y={head}
              width={Math.max(2, x(b.toMs) - x(b.fromMs))}
              height={height}
              className="fill-well"
            />
          ))}
          {cuts.map((ms) => (
            <path key={ms} d={`M${x(ms)} ${head}V${full}`} strokeDasharray="3 3" className="stroke-soft" />
          ))}
          {paths && 'them' in paths && (
            <>
              <path d={paths.them} strokeWidth={2} className="stroke-them" />
              <path d={paths.us} strokeWidth={2} className="stroke-us" />
            </>
          )}
          {paths && 'mixed' in paths && (
            <path d={paths.mixed} strokeWidth={2} className={alone ? 'stroke-them' : 'stroke-chart-base'} />
          )}
          <path d={`M${x(positionMs)} ${head}V${full}`} strokeWidth={2} className="stroke-ink" />
          <path d={`M${x(positionMs) - 5} ${head}h10v5l-5 5l-5 -5z`} className="fill-ink" />
        </svg>
      )}
      <div
        role="slider"
        tabIndex={0}
        aria-label={t('Position in the call', 'Position dans l’appel')}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs / 1000)}
        aria-valuenow={Math.round(positionMs / 1000)}
        aria-valuetext={t(
          `${clock(positionMs / 1000)} of ${clock(durationMs / 1000)}`,
          `${clock(positionMs / 1000)} sur ${clock(durationMs / 1000)}`,
        )}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seekTo(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && seekTo(e)}
        className="focus-inset absolute inset-x-0 bottom-0 cursor-pointer touch-pan-y [--focus-offset:0px]"
        style={{ top: head }}
      />
      {width > 0 &&
        chapters.map((c, i) => {
          const room = x(chapters[i + 1]?.atMs ?? durationMs) - x(c.atMs) - 10;
          return room < 28 ? null : (
            <button
              key={c.atMs}
              type="button"
              onClick={() => onSeek(c.atMs)}
              title={c.title}
              className="absolute top-0 truncate text-left text-sm text-soft hover:text-ink"
              style={{ left: x(c.atMs) + 6, maxWidth: room }}
            >
              {c.title}
            </button>
          );
        })}
      {width > 0 &&
        breaks.map((b) => {
          const room = x(b.toMs) - x(b.fromMs);
          const length = duration(b.lengthMs / 1000);
          const name = b.why === 'hold' ? t('On hold', 'En attente') : t('Paused', 'En pause');
          return (
            <span
              key={b.fromMs}
              data-testid="break"
              title={`${name}, ${length}`}
              className="num pointer-events-none absolute grid content-center justify-items-center overflow-hidden whitespace-nowrap text-xs leading-4 text-soft"
              style={{ left: x(b.fromMs), width: room, top: head, height }}
            >
              <span className={room < 64 ? 'sr-only' : undefined}>{name}</span>
              <span className={room < 32 ? 'sr-only' : undefined}>{length}</span>
            </span>
          );
        })}
      {width > 0 &&
        markers.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-label={`${m.number}, ${clock(m.atMs / 1000)}: ${m.label}`}
            title={m.label}
            onClick={() => (onMarker ? onMarker(m.id) : onSeek(m.atMs))}
            className="num absolute grid size-5 place-items-center rounded-sm bg-ink text-xs font-semibold text-paper outline-paper"
            style={{ left: placed.get(m.id), top: head }}
          >
            {m.number}
          </button>
        ))}
    </div>
  );
}

/** Explains the drawing, once per page. */
export function VoiceKey({ separated }: { separated: boolean }) {
  const t = useT();
  return (
    <p className="mt-1.5 text-sm text-soft">
      {separated
        ? t(
            'Customer above, us below. Bare line: silence.',
            'Client au-dessus, nous en dessous. Ligne nue : silence.',
          )
        : t(
            'The two voices are in one track. Bare line: silence.',
            'Les deux voix sont sur une seule piste. Ligne nue : silence.',
          )}
    </p>
  );
}
