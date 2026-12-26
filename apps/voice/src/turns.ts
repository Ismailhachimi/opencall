import { EAR_FRAME, EAR_FRAME_MS } from './audio/sound.js';

/** Sure that somebody speaks, and sure that nobody does. Between the two, nothing changes. */
const [SPEECH, SILENCE] = [0.5, 0.35];
const START_MS = 96;
/** From here we prepare an answer. The caller often goes on: it is then thrown away. */
const PAUSE_MS = 224;
/** Speaking that long over our voice means "let me talk". A cough does not. */
const INTERRUPT_MS = 320;
/** Kept from before the detector was sure: the first letter of a word. */
const BEFORE = 10;

export interface Listener {
  /** `speech`: part of a sentence of the caller. */
  frame(frame: Int16Array, speech: boolean): void;
  /** They start to speak. `before`: what came just before the detector was sure. */
  begins(before: Int16Array[]): void;
  /** A short silence. `spokenMs`: how long they spoke. */
  pauses(spokenMs: number): void;
  /** They go on after a pause. */
  resumes(): void;
  /** They have been speaking for a while: over our voice, it is an interruption. */
  insists(): void;
}

/** Follows who speaks, from how likely it is that each frame holds a voice. */
export class Turns {
  private readonly before: Int16Array[] = [];
  private voiced = 0;
  private quiet = 0;
  private spoken = 0;
  private talking = false;
  private paused = false;

  constructor(private readonly listener: Listener) {}

  /** Whether the caller is in the middle of a sentence. */
  get busy() {
    return this.talking;
  }

  hear(frame: Int16Array, likely: number) {
    if (likely >= SPEECH) {
      this.voiced += EAR_FRAME_MS;
      this.quiet = 0;
    } else if (likely < SILENCE) {
      this.quiet += EAR_FRAME_MS;
      this.voiced = 0;
    }
    if (!this.talking) {
      if (this.voiced < START_MS) {
        this.before.push(frame);
        if (this.before.length > BEFORE) this.before.shift();
        this.listener.frame(frame, false);
        return;
      }
      this.talking = true;
      this.spoken = 0;
      this.listener.begins(this.before.splice(0));
    }
    this.listener.frame(frame, true);
    if (likely >= SPEECH) this.spoken += EAR_FRAME_MS;
    if (this.voiced === INTERRUPT_MS) this.listener.insists();
    if (this.paused && this.voiced) {
      this.paused = false;
      this.listener.resumes();
    }
    if (!this.paused && this.quiet >= PAUSE_MS) {
      this.paused = true;
      this.listener.pauses(this.spoken);
    }
  }

  /** The sentence is taken: whatever comes next is another one. */
  taken() {
    this.talking = false;
    this.paused = false;
    this.voiced = 0;
    this.before.length = 0;
  }
}
export const SILENT_FRAME = new Int16Array(EAR_FRAME);
