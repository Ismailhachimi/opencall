import type { AssistantReport, Stage } from '@opencall/contracts';
import { EAR_FRAME_MS, EAR_RATE, joined, toWav } from '../audio/sound.js';
import { agreed, Refused } from './fetch.js';

/** Turns what the caller says into text. Sound comes in frames of 32 ms at 16 kHz. */
export interface Hearing {
  /** Every frame, so that a live service hears without a gap. `speech`: part of what the caller is saying. */
  push(frame: Int16Array, speech: boolean): void;
  /** The caller starts a new sentence: the ones before are done with. `before`: its first sounds, already pushed. */
  begin(before: Int16Array[]): void;
  /** Everything said since `begin`. May be asked again, when the caller goes on after a pause. */
  text(signal: AbortSignal): Promise<string>;
  close(): void;
}
type Used = Pick<AssistantReport['used'], 'heardMs'>;

export const hearingOf = (stage: Stage, used: Used): Hearing =>
  stage.service === 'elevenlabs' ? new Live(stage, used) : new Phrases(stage, used);

/** The program of this server, with the request of OpenAI. The sentence is sent once it is over. */
class Phrases implements Hearing {
  private frames: Int16Array[] = [];

  constructor(
    private readonly stage: Stage,
    private readonly used: Used,
  ) {}

  push(frame: Int16Array, speech: boolean) {
    if (speech) this.frames.push(frame);
  }
  begin(before: Int16Array[]) {
    this.frames = [...before];
  }
  async text(signal: AbortSignal): Promise<string> {
    const form = new FormData();
    form.set('file', new Blob([toWav({ rate: EAR_RATE, samples: joined(this.frames) })]), 'speech.wav');
    form.set('model', this.stage.model);
    form.set('response_format', 'json');
    this.used.heardMs += this.frames.length * EAR_FRAME_MS;
    const answer = await fetch(`${this.stage.url}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.stage.key ?? ''}` },
      body: form,
      redirect: 'error',
      signal,
    });
    return ((await (await agreed('hearing', answer)).json()) as { text: string }).text.trim();
  }
  close() {}
}

/**
 * ElevenLabs, live. https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
 * We decide when a sentence ends, with the same ear for every service: it is told to write what it has.
 */
class Live implements Hearing {
  private readonly socket: WebSocket;
  private readonly open: Promise<void>;
  private parts: string[] = [];
  private failed: Error | null = null;
  /** Sound sent since it last wrote. It refuses to write less than 0.3 second. */
  private sentMs = 0;
  /** Answers still to come, and how many of them are about a sentence that is over. */
  private owed = 0;
  private stale = 0;
  private settled: () => void = () => {};

  constructor(
    stage: Stage,
    private readonly used: Used,
  ) {
    const query = `model_id=${stage.model}&audio_format=pcm_${EAR_RATE}&commit_strategy=manual`;
    const url = `${stage.url.replace(/^http/, 'ws')}/v1/speech-to-text/realtime?${query}`;
    // Node takes headers here. Browsers do not, and the types are theirs.
    const options = { headers: { 'xi-api-key': stage.key ?? '' } } as unknown as string[];
    this.socket = new WebSocket(url, options);
    this.open = new Promise((resolve) => {
      this.socket.addEventListener('open', () => resolve());
      this.socket.addEventListener('close', ({ code }) => {
        this.failed ??= new Error(`Live speech to text closed: ${code}`);
        resolve();
        this.settled();
      });
      this.socket.addEventListener('error', () => {});
    });
    this.socket.addEventListener('message', ({ data }) => this.receive(JSON.parse(String(data))));
  }

  private receive(event: { message_type: string; text?: string }) {
    const type = event.message_type;
    // `commit_throttled`: too little sound since the last time, so there is nothing more to write.
    if (type === 'committed_transcript' || type === 'commit_throttled') {
      this.owed = Math.max(0, this.owed - 1);
      if (this.stale) this.stale--;
      else if (event.text) this.parts.push(event.text.trim());
    } else if (/error|exceeded|unaccepted|limited|overflow|exhausted|invalid|insufficient/.test(type)) {
      // The status of a key that is refused, or of a service that has trouble: see `fromStatus` in the API.
      this.failed = new Refused('hearing', /auth|quota|insufficient/.test(type) ? 401 : 500, type);
    }
    if (!this.owed || this.failed) this.settled();
  }

  private send(frame: Int16Array, commit: boolean) {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    const audio = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength).toString('base64');
    this.socket.send(
      JSON.stringify({
        message_type: 'input_audio_chunk',
        audio_base_64: audio,
        commit,
        sample_rate: EAR_RATE,
      }),
    );
  }
  push(frame: Int16Array) {
    this.used.heardMs += EAR_FRAME_MS;
    this.sentMs += EAR_FRAME_MS;
    this.send(frame, false);
  }
  begin() {
    this.parts = [];
    this.stale = this.owed;
  }
  async text(signal: AbortSignal): Promise<string> {
    await this.open;
    if (!this.failed && this.sentMs >= 300) {
      this.sentMs = 0;
      this.owed++;
      this.send(new Int16Array(0), true);
    }
    if (!this.failed && this.owed) {
      await new Promise<void>((resolve) => {
        this.settled = resolve;
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    }
    if (this.failed) throw this.failed;
    return this.parts.filter(Boolean).join(' ');
  }
  close() {
    this.failed ??= new Error('Closed');
    this.socket.close();
  }
}
