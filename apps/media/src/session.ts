import { join } from 'node:path';
import {
  AudioFrame,
  AudioSource,
  LocalAudioTrack,
  Room,
  RoomEvent,
  TrackPublishOptions,
  TrackSource,
} from '@livekit/rtc-node';
import { MEDIA_IDENTITY, type MediaEvent, type MediaScript, type MediaStep } from '@opencall/contracts';
import { holdMusic } from '@opencall/contracts/music';
import { AccessToken } from 'livekit-server-sdk';
import { AHEAD_MS, beep, FRAME, RATE, readWav } from './audio.js';

const BEEP = beep();
const MUSIC = holdMusic();

export interface SessionOptions {
  room: string;
  livekit: { url: string; key: string; secret: string };
  storage: string;
  /** The script the engine wants right now. Null means: leave. */
  script: () => Promise<MediaScript | null>;
  report: (event: MediaEvent) => Promise<unknown>;
}

/** One presence in one room. Plays the current script, and switches as soon as a new one appears. */
export class Session {
  private readonly room = new Room();
  private readonly source = new AudioSource(RATE, 1, AHEAD_MS);
  private readonly digits: string[] = [];
  private digitPressed = () => {};
  private wake = () => {};
  private over = false;

  constructor(private readonly options: SessionOptions) {}

  /** Something may have changed: look again. */
  refresh() {
    this.wake();
  }

  async run() {
    const { room: name, livekit } = this.options;
    const token = new AccessToken(livekit.key, livekit.secret, { identity: MEDIA_IDENTITY, ttl: '5m' });
    token.addGrant({ roomJoin: true, room: name, canPublish: true, canSubscribe: true });
    this.room.on(RoomEvent.DtmfReceived, (_code, digit) => {
      this.digits.push(digit);
      this.digitPressed();
    });
    this.room.on(RoomEvent.Disconnected, () => {
      this.over = true;
      this.wake();
    });
    await this.room.connect(livekit.url, await token.toJwt(), { autoSubscribe: false, dynacast: false });
    try {
      const track = LocalAudioTrack.createAudioTrack('media', this.source);
      const options = new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE });
      await this.room.localParticipant!.publishTrack(track, options);
      await this.follow();
    } finally {
      await this.room.disconnect().catch(() => undefined);
      await this.source.close();
    }
  }

  private async follow() {
    let version = '';
    let playing = new AbortController();
    let previous = Promise.resolve();
    while (!this.over) {
      const changed = new Promise<void>((resolve) => {
        this.wake = resolve;
      });
      const script = await this.options.script();
      if (!script) break;
      if (script.version !== version) {
        version = script.version;
        playing.abort();
        this.source.clearQueue();
        playing = new AbortController();
        const { signal } = playing;
        // The source refuses a sound while it still holds the last piece of the one that was stopped.
        previous = previous
          .then(() => this.play(script, signal))
          .catch((error) => console.error(`[${script.room}]`, error));
      }
      await changed;
    }
    playing.abort();
    this.source.clearQueue();
  }

  private async play(script: MediaScript, stop: AbortSignal) {
    const { callId, version } = script;
    for (const step of script.steps) {
      if (stop.aborted) return;
      if (step.type === 'gather') {
        const { digit, heard } = await this.gather(step, stop);
        if (stop.aborted) return;
        await this.options.report(
          digit ? { callId, version, type: 'digit', digit } : { callId, version, type: 'no_input', heard },
        );
        return;
      }
      await this.playStep(step, stop);
    }
    await this.source.waitForPlayout();
    if (!stop.aborted) await this.options.report({ callId, version, type: 'done' });
  }

  private async playStep(step: Exclude<MediaStep, { type: 'gather' }>, stop: AbortSignal) {
    if (step.type === 'beep') return this.send(BEEP, stop);
    if (step.type === 'play') return this.sendFile(step.file, stop);
    const music = step.file ? await this.load(step.file).catch(() => MUSIC) : MUSIC;
    while (!stop.aborted) await this.send(music, stop);
  }

  /** A missing or broken file must not leave a caller stuck: skip it, and say so. */
  private async sendFile(file: string, stop: AbortSignal): Promise<boolean> {
    const samples = await this.load(file).catch((error) => {
      console.error(error);
      return null;
    });
    if (samples) await this.send(samples, stop);
    return !!samples?.length;
  }

  private load(file: string) {
    return readWav(join(this.options.storage, file));
  }

  private async send(samples: Int16Array, stop: AbortSignal) {
    for (let at = 0; at < samples.length && !stop.aborted; at += FRAME) {
      const data = new Int16Array(FRAME);
      data.set(samples.subarray(at, at + FRAME));
      // Resolves at playing speed: the source accepts only AHEAD_MS in advance.
      await this.source.captureFrame(new AudioFrame(data, RATE, 1, FRAME));
    }
  }

  /** Plays a menu or a notice and waits for one of its keys. People may answer before the end. */
  private async gather(
    step: Extract<MediaStep, { type: 'gather' }>,
    stop: AbortSignal,
  ): Promise<{ digit: string | null; heard: boolean }> {
    this.digits.length = 0;
    let heard = false;
    const answered = new AbortController();
    const take = () => {
      const digit = this.digits.find((d) => step.digits.includes(d));
      if (digit) {
        answered.abort();
        this.source.clearQueue();
      }
      return digit ?? null;
    };
    this.digitPressed = take;
    const either = AbortSignal.any([stop, answered.signal]);
    for (let round = 0; round < step.repeat && !either.aborted; round++) {
      heard = await this.sendFile(step.file, either);
      // Sent is not heard yet: what comes next would cut the last words.
      if (!either.aborted) await this.source.waitForPlayout();
      await sleep(step.timeoutMs, either);
    }
    this.digitPressed = () => {};
    if (answered.signal.aborted) this.source.clearQueue();
    return { digit: take(), heard };
  }
}

const sleep = (ms: number, stop: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (stop.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    const wake = () => {
      clearTimeout(timer);
      resolve();
    };
    stop.addEventListener('abort', wake, { once: true });
  });
