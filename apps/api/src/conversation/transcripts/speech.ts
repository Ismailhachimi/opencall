import { openAsBlob } from 'node:fs';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CONFIG, type Config } from '../../common/config.js';
import type { Answer } from './merge.js';

const seconds = z.coerce.number().min(0);
const word = z.object({
  start: seconds,
  end: seconds,
  word: z.string().optional(),
  text: z.string().optional(),
  unsure: z.boolean().optional(),
});
const answer = z.object({
  text: z.string().optional(),
  language: z.string().nullish(),
  segments: z.array(word.extend({ words: z.array(word).nullish() })).nullish(),
  words: z.array(word).nullish(),
}) satisfies z.ZodType<Answer>;

/** The service refuses this sound: asking again cannot work. Any other error is worth another try. */
export class SoundRefused extends Error {}

/**
 * Asks a speech service what was said, in the format of OpenAI: the `stt` container of this server, or a service
 * outside. See docs/runbooks/speech.md
 */
@Injectable()
export class Speech {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  get available() {
    return !!this.config.SPEECH_URL;
  }
  get model() {
    return this.config.SPEECH_MODEL!;
  }

  async transcribe(file: string): Promise<Answer> {
    const { SPEECH_URL: url, SPEECH_KEY: key, SPEECH_MODEL: model } = this.config;
    // Mistral has the same request, with a list written another way.
    const list = new URL(url!).hostname.endsWith('mistral.ai')
      ? 'timestamp_granularities'
      : 'timestamp_granularities[]';
    const form = new FormData();
    form.set('file', await openAsBlob(file, { type: 'audio/flac' }), 'call.flac');
    form.set('model', model!);
    form.set('response_format', 'verbose_json');
    form.append(list, 'word');
    form.append(list, 'segment');
    const response = await fetch(`${url!.replace(/\/+$/, '')}/audio/transcriptions`, {
      method: 'POST',
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      body: form,
      redirect: 'error',
    });
    if (!response.ok) {
      const { status } = response;
      await response.body?.cancel();
      const refused = [400, 413, 415, 422].includes(status);
      throw refused
        ? new SoundRefused(`The speech service refused this sound: HTTP ${status}`)
        : new Error(`The speech service answered HTTP ${status}`);
    }
    return answer.parse(await response.json());
  }
}
