import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { afterBreak, partAt, type Timeline } from './timeline';

export const RATES = [1, 1.25, 1.5, 2] as const;
export type Rate = (typeof RATES)[number];
interface State {
  /** Position in the timeline, in milliseconds. */
  at: number;
  playing: boolean;
  failed: boolean;
  rate: Rate;
  skip: boolean;
}
const KEY = 'opencall:player';
/** What this person chose last time. */
function remembered(): Pick<State, 'rate' | 'skip'> {
  try {
    const { rate, skip } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { rate: RATES.includes(rate) ? rate : 1, skip: skip === true };
  } catch {
    return { rate: 1, skip: false };
  }
}

/**
 * Plays the recordings of a call as if they were one. The sound is asked for when somebody presses Play and not
 * before: the server writes down who listened to what.
 */
export class Player {
  private state: State = { at: 0, playing: false, failed: false, rate: 1, skip: false };
  private readonly listeners = new Set<() => void>();
  private audio: HTMLAudioElement | null = null;
  /** The recording that `audio` holds. */
  private part = -1;
  private frame = 0;

  constructor(
    readonly timeline: Timeline,
    private readonly source: (recordingId: string) => string,
  ) {
    if (typeof window !== 'undefined') Object.assign(this.state, remembered());
  }

  readonly get = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  play(from = this.state.at) {
    if (!this.timeline.parts.length) return;
    // At the end, Play starts again.
    const at = from >= this.timeline.durationMs - 250 ? 0 : Math.max(0, from);
    this.set({ at, playing: true, failed: false });
    const audio = this.load(at);
    audio.play().catch((error: DOMException) => {
      // Another request took its place: it is not a failure.
      if (error.name !== 'AbortError') this.fail();
    });
    this.follow();
  }
  pause() {
    this.audio?.pause();
    this.set({ playing: false });
  }
  toggle() {
    if (this.state.playing) this.pause();
    else this.play();
  }
  seek(ms: number) {
    const at = Math.min(this.timeline.durationMs, Math.max(0, ms));
    if (this.state.playing) return this.play(at);
    this.set({ at });
  }
  move(ms: number) {
    this.seek(this.state.at + ms);
  }
  setRate(rate: Rate) {
    if (this.audio) this.audio.playbackRate = rate;
    this.choose({ rate });
  }
  setSkip(skip: boolean) {
    this.choose({ skip });
  }
  private choose(change: Partial<Pick<State, 'rate' | 'skip'>>) {
    this.set(change);
    localStorage.setItem(KEY, JSON.stringify({ rate: this.state.rate, skip: this.state.skip }));
  }
  /** Leaves the page. The same player can be used again. */
  stop() {
    this.pause();
    if (!this.audio) return;
    this.audio.removeAttribute('src');
    this.audio.load();
    this.audio = null;
    this.part = -1;
  }

  private load(at: number): HTMLAudioElement {
    this.audio ??= this.open();
    const audio = this.audio;
    const index = partAt(this.timeline, at);
    const part = this.timeline.parts[index]!;
    if (this.part !== index) {
      this.part = index;
      audio.src = this.source(part.id);
      audio.defaultPlaybackRate = this.state.rate;
      audio.playbackRate = this.state.rate;
    }
    const seconds = (at - part.fromMs) / 1000;
    if (Math.abs(audio.currentTime - seconds) > 0.05) audio.currentTime = seconds;
    return audio;
  }
  private open() {
    const audio = new Audio();
    audio.preload = 'auto';
    // The keys of a headset or a keyboard act on the sound without asking us.
    audio.onplay = () => !this.state.playing && this.play();
    audio.onpause = () => {
      if (this.state.playing && !audio.ended && audio.src) this.set({ playing: false });
    };
    audio.onended = () => this.next();
    audio.onerror = () => audio.getAttribute('src') && this.fail();
    // Still counts when the tab is hidden and nothing is drawn.
    audio.ontimeupdate = () => this.tick();
    return audio;
  }
  private next() {
    const part = this.timeline.parts[this.part + 1];
    if (part) this.play(part.fromMs);
    else this.set({ at: this.timeline.durationMs, playing: false });
  }
  private fail() {
    this.part = -1;
    this.set({ playing: false, failed: true });
  }

  private follow() {
    cancelAnimationFrame(this.frame);
    const draw = () => {
      if (!this.state.playing) return;
      this.tick();
      this.frame = requestAnimationFrame(draw);
    };
    this.frame = requestAnimationFrame(draw);
  }
  private tick() {
    const { audio, state, timeline } = this;
    const part = timeline.parts[this.part];
    if (!audio || !part || !state.playing || audio.seeking || audio.ended || !audio.readyState) return;
    const at = part.fromMs + Math.min(part.durationMs, audio.currentTime * 1000);
    const after = afterBreak(timeline.breaks, at);
    if (after !== null) return this.play(after);
    if (state.skip) {
      const quiet = timeline.quiet.find(([from, to]) => at >= from + 300 && at < to - 500);
      // A breath is left before the next word.
      if (quiet) return this.play(quiet[1] - 250);
    }
    // Twenty times a second is enough for the eye.
    if (Math.abs(at - state.at) >= 50) this.set({ at });
  }
}

export function usePlayer(timeline: Timeline, source: (recordingId: string) => string) {
  // `source` is written again on each drawing, and always says the same.
  const player = useMemo(() => new Player(timeline, source), [timeline]);
  useEffect(() => () => player.stop(), [player]);
  return player;
}
/** Draws again only when what `select` returns has changed. */
export function useSound<R>(player: Player, select: (state: State) => R): R {
  const read = () => select(player.get());
  return useSyncExternalStore(player.subscribe, read, read);
}
