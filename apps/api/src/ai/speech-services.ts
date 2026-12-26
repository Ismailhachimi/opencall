import { openAsBlob } from 'node:fs';
import { z } from 'zod';
import { bearer, callJson } from './provider.js';
import { fetchFor, type Route } from './router.js';

/** What a service heard in one piece of sound, in seconds from its start. */
export interface Answer {
  text?: string | undefined;
  language?: string | null | undefined;
  segments?: Timed[] | null | undefined;
  /** OpenAI puts the words next to the segments, others inside. */
  words?: Timed[] | null | undefined;
}
export interface Timed {
  start: number;
  end: number;
  text?: string | undefined;
  word?: string | undefined;
  unsure?: boolean | undefined;
  words?: Timed[] | null | undefined;
}
export interface Heard {
  answer: Answer;
  /** Billed, when the service says it. */
  seconds?: number | undefined;
}
interface SpeechService {
  /** It gives no times: every sentence is sent alone, so that we know when it was said. */
  sentences?: boolean;
  /** Requests at the same time for one recording. */
  parallel: number;
  hear: (route: Route<'speech'>, file: string) => Promise<Heard>;
}

const seconds = z.coerce.number().min(0);
const word = z.object({
  start: seconds,
  end: seconds,
  word: z.string().optional(),
  text: z.string().optional(),
  unsure: z.boolean().optional(),
});
const verbose = z.object({
  text: z.string().optional(),
  language: z.string().nullish(),
  segments: z.array(word.extend({ words: z.array(word).nullish() })).nullish(),
  words: z.array(word).nullish(),
});

async function form(file: string, fields: Record<string, string>) {
  const form = new FormData();
  form.set('file', await openAsBlob(file, { type: 'audio/flac' }), 'call.flac');
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}
/** Outside, a piece of five minutes takes seconds. */
const OUTSIDE_MS = 3 * 60_000;
/** Our own program can be slower than the call on a small server. */
const LOCAL_MS = 20 * 60_000;

/** The transcription request of OpenAI's first model, which many servers copy: ours, and any other address. */
const copy =
  (timeoutMs: number): SpeechService['hear'] =>
  async (route, file) => {
    const body = await form(file, { model: route.model, response_format: 'verbose_json' });
    for (const each of ['word', 'segment']) body.append('timestamp_granularities[]', each);
    const url = `${route.baseUrl.replace(/\/+$/, '')}/audio/transcriptions`;
    const answer = await callJson(
      fetchFor(route),
      url,
      { headers: bearer(route.key), body, timeoutMs },
      verbose,
    );
    return { answer };
  };

/** https://developers.openai.com/api/docs/guides/speech-to-text : plain text only, and the languages. */
const openai: SpeechService['hear'] = async (route, file) => {
  const said = await callJson(
    fetchFor(route),
    `${route.baseUrl}/audio/transcriptions`,
    {
      headers: bearer(route.key),
      body: await form(file, { model: route.model, response_format: 'json' }),
      timeoutMs: OUTSIDE_MS,
    },
    z.object({
      text: z.string(),
      languages: z.array(z.object({ code: z.string() })).nullish(),
      usage: z.object({ seconds: z.number().optional() }).nullish(),
    }),
  );
  const language = said.languages?.[0]?.code ?? null;
  return { answer: { text: said.text, language }, seconds: said.usage?.seconds };
};

/** https://docs.mistral.ai/api/endpoint/audio/transcriptions : a time per sentence, and an error for words. */
const mistral: SpeechService['hear'] = async (route, file) => {
  const said = await callJson(
    fetchFor(route),
    `${route.baseUrl}/audio/transcriptions`,
    {
      headers: bearer(route.key),
      body: await form(file, { model: route.model, timestamp_granularities: 'segment' }),
      timeoutMs: OUTSIDE_MS,
    },
    verbose.extend({ usage: z.object({ prompt_audio_seconds: z.number().nullish() }).nullish() }),
  );
  return { answer: said, seconds: said.usage?.prompt_audio_seconds ?? undefined };
};

/** https://elevenlabs.io/docs/api-reference/speech-to-text/convert : a time per word, and how sure it is. */
const elevenlabs: SpeechService['hear'] = async (route, file) => {
  const said = await callJson(
    fetchFor(route),
    `${route.baseUrl}/v1/speech-to-text`,
    {
      headers: { 'xi-api-key': route.key ?? '' },
      body: await form(file, {
        model_id: route.model,
        timestamps_granularity: 'word',
        diarize: 'false',
        // No "(laughter)" in the text of a call.
        tag_audio_events: 'false',
      }),
      timeoutMs: OUTSIDE_MS,
    },
    z.object({
      text: z.string(),
      language_code: z.string().nullish(),
      words: z.array(
        z.object({
          text: z.string(),
          start: z.number().nullish(),
          end: z.number().nullish(),
          type: z.string(),
          logprob: z.number().nullish(),
        }),
      ),
    }),
  );
  const words = said.words.flatMap(({ type, text, start, end, logprob }) =>
    type === 'word' && start != null && end != null
      ? [{ text, start, end, unsure: Math.exp(logprob ?? 0) < 0.5 }]
      : [],
  );
  return { answer: { text: said.text, language: said.language_code, words } };
};

export const SPEECH_SERVICES: Partial<Record<Route['service'], SpeechService>> = {
  // One at a time: it does not work faster with two.
  local: { parallel: 1, hear: copy(LOCAL_MS) },
  custom: { parallel: 2, hear: copy(OUTSIDE_MS) },
  openai: { parallel: 4, hear: openai, sentences: true },
  mistral: { parallel: 2, hear: mistral },
  elevenlabs: { parallel: 2, hear: elevenlabs },
};
