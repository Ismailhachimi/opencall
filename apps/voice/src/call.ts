import {
  ASSISTANT_LIMITS,
  type AssistantContext,
  type AssistantReport,
  type VoiceOrder,
} from '@opencall/contracts';
import type { InferenceSession } from 'onnxruntime-node';
import type { Api } from './api.js';
import { Mouth } from './audio/mouth.js';
import { EAR_FRAME_MS } from './audio/sound.js';
import { SpeechDetector } from './audio/vad.js';
import { enter, type LiveKitAccess } from './room.js';
import { Refused } from './stages/fetch.js';
import { type Hearing, hearingOf } from './stages/hearing.js';
import { speakingOf } from './stages/speaking.js';
import { thinkingOf } from './stages/thinking.js';
import { unfinished } from './talk/checks.js';
import { Conversation, ours, type Sentence } from './talk/conversation.js';
import { SILENT_FRAME, Turns } from './turns.js';

/** We never answer sooner after their last word: people breathe. Longer when the sentence is not over. */
const [POLITE_MS, PATIENT_MS] = [700, 1_500];
/** Nobody says anything. */
const SILENCE_MS = 6_000;
/** A sound that short, and without a word, is not a sentence we failed to hear. */
const WORDS_MS = 600;

export interface CallOptions {
  livekit: LiveKitAccess;
  api: Api;
  detector: InferenceSession;
  /** The order the engine wants followed right now. Null: leave. */
  order: () => Promise<VoiceOrder | null>;
}

/** One conversation with one caller. It ends by itself, and the engine decides what happens next. */
export class Call {
  private readonly used: AssistantReport['used'] = {
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output: 0,
    heardMs: 0,
    characters: 0,
  };
  private readonly stopped = new AbortController();
  private talk!: Conversation;
  private mouth!: Mouth;
  private hearing!: Hearing;
  private turns!: Turns;
  /** When the caller had heard the notice. 0: not yet. */
  private startedAt = 0;
  /** What we are preparing or saying. `aloud`: the caller hears it. */
  private answer: { stop: AbortController; aloud: boolean } | null = null;
  /** Since when nobody speaks. */
  private quietSince = 0;
  private silences = 0;
  private misheard = 0;
  private frameAt = 0;
  private seq = 0;
  private reports: Promise<void> = Promise.resolve();
  private readonly frames: Int16Array[] = [];
  private listening = false;

  constructor(
    private readonly first: VoiceOrder,
    private readonly options: CallOptions,
  ) {}

  /** The engine changed its order, or took it away. */
  async refresh() {
    const order = await this.options.order();
    if (order?.version !== this.first.version) this.finish('done', 'dismissed');
    else if (order.talk) this.begin();
  }

  async run() {
    const { first, options } = this;
    const { signal } = this.stopped;
    const [context, room] = await Promise.all([
      options.api.context(first.callId, first.version),
      enter(first.room, first.caller, options.livekit, {
        frame: (frame) => this.receive(frame),
        star: () => this.finish('voicemail', 'star'),
        gone: () => this.finish('done', 'the caller is gone'),
      }),
    ]);
    const clock = setInterval(() => this.tick(), 200);
    try {
      this.prepare(context, room.source);
      const detector = new SpeechDetector(options.detector);
      this.detect = (frame) => detector.listen(frame);
      this.report('ready');
      // Paid once by this worker, then said for nothing.
      void this.mouth.learn(context.language, signal).catch(() => undefined);
      await this.refresh();
      if (!signal.aborted) {
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
      }
    } finally {
      clearInterval(clock);
      this.stopped.abort();
      this.answer?.stop.abort();
      this.hearing?.close();
      await this.reports.catch(() => undefined);
      await room.leave();
    }
  }
  private detect: (frame: Int16Array) => Promise<number> = async () => 0;

  private prepare(context: AssistantContext, source: ConstructorParameters<typeof Mouth>[0]) {
    const { stages, language } = context;
    this.hearing = hearingOf(stages.hearing, this.used);
    const voice = `${stages.speaking.service} ${stages.speaking.voices[language]}`;
    this.mouth = new Mouth(source, speakingOf(stages.speaking, this.used), voice);
    this.talk = new Conversation(context, thinkingOf(stages.thinking, this.used), () => this.elapsed);
    this.turns = new Turns({
      frame: (frame, speech) => this.hearing.push(frame, speech),
      begins: (before) => {
        this.hearing.begin(before);
        this.quietSince = 0;
      },
      pauses: (spokenMs) => void this.respond(spokenMs),
      // They had not finished: what we were preparing is worth nothing.
      resumes: () => {
        if (!this.answer?.aloud) this.answer?.stop.abort();
      },
      insists: () => {
        if (this.answer?.aloud) this.answer.stop.abort();
      },
    });
  }

  private get elapsed() {
    return this.startedAt ? Date.now() - this.startedAt : 0;
  }

  private begin() {
    if (this.startedAt) return;
    this.startedAt = Date.now();
    this.frameAt = Date.now();
    this.quietSince = Date.now();
  }

  // ------------------------------------------------------------------ Hearing

  private receive(frame: Int16Array) {
    // Before that, they are listening to the notice.
    if (!this.startedAt || this.talk.over || this.stopped.signal.aborted) return;
    this.frameAt = Date.now();
    this.frames.push(frame);
    if (!this.listening) void this.listen().catch((error) => this.fail(error));
  }
  /** One frame after the other, in order. */
  private async listen() {
    this.listening = true;
    for (let frame = this.frames.shift(); frame; frame = this.frames.shift()) {
      this.turns.hear(frame, await this.detect(frame));
    }
    this.listening = false;
  }

  private tick() {
    if (!this.startedAt || this.stopped.signal.aborted) return;
    if (this.elapsed >= ASSISTANT_LIMITS.stopMs) {
      this.finish(this.talk.note ? 'done' : 'voicemail', 'time');
      return;
    }
    if (this.talk.over) return;
    // Some lines send nothing at all when nobody speaks: that silence counts too.
    if (Date.now() - this.frameAt > 200) {
      for (let ms = 0; ms < 200; ms += EAR_FRAME_MS) this.frames.push(SILENT_FRAME);
      if (!this.listening) void this.listen().catch((error) => this.fail(error));
    }
    if (this.answer) return;
    if (this.elapsed >= ASSISTANT_LIMITS.wrapUpMs && !this.turns.busy) {
      void this.speak(this.talk.wrapUp());
    } else if (this.quietSince && Date.now() - this.quietSince >= SILENCE_MS) {
      const { say } = this.talk;
      void this.speak(++this.silences < 2 ? ours(say.stillThere) : this.talk.giveUp(say.message));
    }
  }

  // ------------------------------------------------------------------ Answering

  /**
   * The caller has just paused. The answer is prepared at once, and said only if the silence lasts: most of the
   * waiting is spent while they could still be speaking.
   */
  private async respond(spokenMs: number) {
    const pausedAt = Date.now() - 224;
    this.answer?.stop.abort();
    const mine = { stop: new AbortController(), aloud: false };
    this.answer = mine;
    const signal = AbortSignal.any([mine.stop.signal, this.stopped.signal]);
    const slow = setTimeout(() => {
      if (!mine.aloud) this.finish('voicemail', 'no answer in time');
    }, ASSISTANT_LIMITS.replyMs);
    const marks: Record<string, number> = {};
    const mark = (name: string) => {
      marks[name] ??= Date.now() - pausedAt;
    };
    try {
      const text = await this.hearing.text(signal);
      mark('heard');
      if (signal.aborted) return;
      if (!text) return await this.unheard(spokenMs, mine, signal);
      const until = pausedAt + (unfinished(text) ? PATIENT_MS : POLITE_MS);
      const reply = this.talk.reply(text, signal);
      await this.mouth.say(marked(reply.sentences, mark), {
        language: () => this.talk.language,
        signal,
        ready: async () => {
          mark('voice');
          await sleep(until - Date.now(), signal);
          if (signal.aborted) return false;
          mine.aloud = true;
          this.silences = 0;
          this.misheard = 0;
          this.turns.taken();
          reply.keep();
          this.report('talking');
          console.log(
            `[${this.first.room}] answered in ${Date.now() - pausedAt} ms ${JSON.stringify(marks)}`,
          );
          return true;
        },
        started: (sentence) => this.talk.said(sentence),
      });
    } catch (error) {
      if (!signal.aborted) this.fail(error);
    } finally {
      clearTimeout(slow);
      this.done(mine);
    }
  }

  private async unheard(spokenMs: number, mine: NonNullable<Call['answer']>, signal: AbortSignal) {
    await sleep(POLITE_MS, signal);
    if (signal.aborted) return;
    this.turns.taken();
    if (spokenMs < WORDS_MS) return;
    this.done(mine);
    const { say } = this.talk;
    await this.speak(++this.misheard < 2 ? ours(say.repeat) : this.talk.giveUp(say.badLine));
  }

  /** Says something of our own. */
  private async speak(sentence: Sentence) {
    const mine = { stop: new AbortController(), aloud: true };
    this.answer = mine;
    const signal = AbortSignal.any([mine.stop.signal, this.stopped.signal]);
    try {
      await this.mouth.say(one(sentence), {
        language: () => this.talk.language,
        signal,
        ready: async () => true,
        started: (s) => this.talk.said(s),
      });
    } catch (error) {
      if (!signal.aborted) this.fail(error);
    } finally {
      this.done(mine);
    }
  }

  private done(mine: NonNullable<Call['answer']>) {
    if (this.answer !== mine) return;
    this.answer = null;
    this.quietSince = this.turns.busy ? 0 : Date.now();
    if (this.talk.over) this.finish(this.talk.over);
    else if (mine.aloud) this.report('talking');
  }

  // ------------------------------------------------------------------ Telling the engine

  private report(state: AssistantReport['state'], why?: string, refused?: Refused) {
    const { version, callId } = this.first;
    const report = {
      version,
      seq: this.seq++,
      state,
      why: why?.slice(0, 300),
      refused: refused?.told,
      ...this.talk.state,
      used: { ...this.used },
    };
    this.reports = this.reports.then(() => this.options.api.report(callId, report));
    this.reports.catch(() => this.stopped.abort());
  }

  /** Nothing more is said here. The engine hangs up, or plays the voicemail. */
  private finish(state: 'done' | 'voicemail', why?: string, refused?: Refused) {
    if (this.stopped.signal.aborted) return;
    if (why) console.log(`[${this.first.room}] over: ${state}, ${why}`);
    if (this.talk) this.report(state, why, refused);
    this.stopped.abort();
  }
  private fail(error: unknown) {
    const why = error instanceof Error ? error.message : String(error);
    this.finish('voicemail', why, error instanceof Refused ? error : undefined);
  }
  /** This worker stops: the caller must not wait for it. */
  quit() {
    this.finish('voicemail', 'the worker stops');
  }
}

async function* one(sentence: Sentence) {
  yield sentence;
}
async function* marked(sentences: AsyncIterable<Sentence>, mark: (name: string) => void) {
  for await (const sentence of sentences) {
    mark('sentence');
    yield sentence;
  }
}
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted || ms <= 0) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
