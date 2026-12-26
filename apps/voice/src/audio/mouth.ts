import { AudioFrame, type AudioSource } from '@livekit/rtc-node';
import type { NoticeLanguage } from '@opencall/contracts';
import type { Speaking } from '../stages/speaking.js';
import type { Sentence } from '../talk/conversation.js';
import { PHRASES } from '../talk/phrases.js';
import { MOUTH_RATE, resample, type Sound, withoutSilence } from './sound.js';

/** 100 ms at a time: see `FRAME` in the media worker. */
const FRAME = MOUTH_RATE / 10;
export const MOUTH_AHEAD_MS = 300;

/** Our own sentences, already read, by voice: said again without waiting nor paying. */
const known = new Map<string, Sound[]>();
const fixed = new Set(
  Object.values(PHRASES).flatMap((p) => Object.values(p).filter((v) => typeof v === 'string')),
);

interface Order {
  language: () => NoticeLanguage;
  signal: AbortSignal;
  /** The first sound is ready. False: do not say it. */
  ready: () => Promise<boolean>;
  /** The caller begins to hear this one. */
  started: (sentence: Sentence) => void;
}

/** Says sentences one after the other. The next one is read while the previous one plays. */
export class Mouth {
  constructor(
    private readonly source: AudioSource,
    private readonly speaking: Speaking,
    private readonly voice: string,
  ) {}

  /** Resolves once the caller has heard everything, or as soon as `signal` stops it. */
  async say(sentences: AsyncIterable<Sentence>, { language, signal, ready, started }: Order) {
    const queue = new Queue<{ sentence: Sentence; sounds: Queue<Sound> }>();
    const reading = (async () => {
      try {
        for await (const sentence of sentences) {
          if (signal.aborted) break;
          const sounds = new Queue<Sound>();
          queue.push({ sentence, sounds });
          await this.read(sentence.text, language(), signal, sounds);
        }
        queue.end();
      } catch (error) {
        queue.end(error);
      }
    })();
    try {
      let first = true;
      for await (const { sentence, sounds } of queue) {
        let begun = false;
        for await (const sound of sounds) {
          if (signal.aborted) return;
          if (first && !(await ready())) return;
          first = false;
          if (!begun) started(sentence);
          await this.play(begun ? sound : withoutSilence(sound), signal);
          begun = true;
        }
      }
      if (!signal.aborted) await this.source.waitForPlayout();
    } finally {
      if (signal.aborted) this.source.clearQueue();
      await reading;
    }
  }

  private async read(text: string, language: NoticeLanguage, signal: AbortSignal, into: Queue<Sound>) {
    const name = `${this.voice} ${language} ${text}`;
    try {
      const again = known.get(name);
      const sounds: Sound[] = [];
      for await (const sound of again ?? this.speaking.say(text, language, signal)) {
        sounds.push(sound);
        into.push(sound);
      }
      if (fixed.has(text) && !signal.aborted) known.set(name, sounds);
      into.end();
    } catch (error) {
      into.end(error);
    }
  }

  /** Reads what is likely to be said, while the caller listens to the notice. */
  async learn(language: NoticeLanguage, signal: AbortSignal) {
    const { unknown, noPromise, repeat, stillThere, passedOn } = PHRASES[language];
    for (const text of [unknown, passedOn, noPromise, repeat, stillThere]) {
      if (!signal.aborted) await this.read(text, language, signal, new Queue());
    }
  }

  private async play(sound: Sound, signal: AbortSignal) {
    const samples = resample(sound, MOUTH_RATE);
    for (let at = 0; at < samples.length && !signal.aborted; at += FRAME) {
      // The last piece stays short: silence in the middle of a word would be heard.
      const data = samples.slice(at, at + FRAME);
      // Resolves at playing speed: the source accepts only MOUTH_AHEAD_MS in advance.
      await this.source.captureFrame(new AudioFrame(data, MOUTH_RATE, 1, data.length));
    }
  }
}

/** Somebody writes, somebody else reads. */
class Queue<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private over = false;
  private error: unknown;
  private wake = () => {};

  push(item: T) {
    this.items.push(item);
    this.wake();
  }
  end(error?: unknown) {
    this.over = true;
    this.error = error;
    this.wake();
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      if (this.items.length) yield this.items.shift()!;
      else if (this.over) {
        if (this.error) throw this.error;
        return;
      } else {
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
      }
    }
  }
}
