import { beforeEach, expect, it, vi } from 'vitest';
import { Player } from './player';
import type { Timeline } from './timeline';

/** What a browser does, without sound. */
class FakeAudio {
  static last: FakeAudio;
  src = '';
  currentTime = 0;
  playbackRate = 1;
  readyState = 4;
  ended = false;
  seeking = false;
  paused = true;
  onplay?: () => void;
  onpause?: () => void;
  onended?: () => void;
  onerror?: () => void;
  ontimeupdate?: () => void;
  constructor() {
    FakeAudio.last = this;
  }
  play = vi.fn(async () => {
    this.paused = false;
    this.ended = false;
  });
  pause() {
    this.paused = true;
    this.onpause?.();
  }
  load() {}
  getAttribute() {
    return this.src;
  }
  removeAttribute() {
    this.src = '';
  }
  /** Lets some of the sound go by. */
  reach(seconds: number) {
    this.currentTime = seconds;
    this.ontimeupdate?.();
  }
}
const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
  });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

const timeline: Timeline = {
  parts: [
    { id: 'a', kind: 'call', fromMs: 0, durationMs: 10_000, callMs: 0 },
    { id: 'b', kind: 'call', fromMs: 10_000, durationMs: 5000, callMs: 60_000 },
  ],
  durationMs: 15_000,
  separated: true,
  alone: false,
  peaks: null,
  quiet: [[4000, 8000]],
  breaks: [{ why: 'hold', fromMs: 11_000, toMs: 14_000, lengthMs: 2500 }],
};
const player = () => new Player(timeline, (id) => `/sound/${id}`);

it('asks for the sound only when somebody plays it', () => {
  const p = player();
  p.seek(12_000);
  expect(p.get()).toMatchObject({ at: 12_000, playing: false });
  p.play();
  expect(FakeAudio.last).toMatchObject({ src: '/sound/b', currentTime: 2 });
});

it('goes from one recording to the next, then stops', () => {
  const p = player();
  p.play();
  FakeAudio.last.reach(9.9);
  FakeAudio.last.onended?.();
  expect(FakeAudio.last).toMatchObject({ src: '/sound/b', currentTime: 0 });
  FakeAudio.last.reach(0.5);
  expect(p.get()).toMatchObject({ at: 10_500, playing: true });
  FakeAudio.last.reach(1.1);
  expect(p.get(), 'nobody listens to a hold').toMatchObject({ at: 14_000, playing: true });
  FakeAudio.last.onended?.();
  expect(p.get()).toMatchObject({ at: 15_000, playing: false });
  p.play();
  expect(FakeAudio.last.src).toBe('/sound/a');
});

it('jumps over a silence only when asked, and remembers it', () => {
  const p = player();
  p.play();
  FakeAudio.last.reach(4.5);
  expect(p.get().at).toBe(4500);
  p.setSkip(true);
  FakeAudio.last.reach(4.6);
  expect(p.get().at).toBe(7750);
  p.setRate(1.5);
  expect(player().get()).toMatchObject({ skip: true, rate: 1.5 });
});

it('says when the sound cannot be played', () => {
  const p = player();
  p.play();
  FakeAudio.last.onerror?.();
  expect(p.get()).toMatchObject({ playing: false, failed: true });
  p.play();
  expect(p.get()).toMatchObject({ playing: true, failed: false });
});
