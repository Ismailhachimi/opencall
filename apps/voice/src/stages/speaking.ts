import {
  ASSISTANT_LIMITS,
  type AssistantReport,
  type NoticeLanguage,
  type Stages,
} from '@opencall/contracts';
import { fromWav, type Sound, toSamples } from '../audio/sound.js';
import { agreed, safeFetch } from './fetch.js';

/** Reads a sentence aloud, piece by piece. */
export interface Speaking {
  say(text: string, language: NoticeLanguage, signal: AbortSignal): AsyncIterable<Sound>;
}
type Stage = Stages['speaking'];

export function speakingOf(stage: Stage, used: Pick<AssistantReport['used'], 'characters'>): Speaking {
  const read = { elevenlabs, mistral }[stage.service as string] ?? piper;
  return {
    async *say(text, language, signal) {
      used.characters += text.length;
      // The money of this call was reserved for that many.
      if (used.characters > ASSISTANT_LIMITS.characters) throw new Error('Too much to read aloud');
      yield* read(stage, text, language, signal);
    },
  };
}
type Read = (
  stage: Stage,
  text: string,
  language: NoticeLanguage,
  signal: AbortSignal,
) => AsyncGenerator<Sound>;

async function send(
  stage: Stage,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
) {
  const answer = await safeFetch(stage)(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  return agreed('speaking', answer);
}

/** The voice of this server. It reads the whole sentence at once, in less than a tenth of a second. */
const piper: Read = async function* (stage, text, language, signal) {
  const answer = await send(stage, stage.url, {}, { text, voice: stage.voices[language] }, signal);
  yield fromWav(Buffer.from(await answer.arrayBuffer()));
};

/** https://docs.mistral.ai/api/endpoint/audio/speech : the whole sentence at once. */
const mistral: Read = async function* (stage, text, language, signal) {
  const headers = { Authorization: `Bearer ${stage.key ?? ''}` };
  const voice_id = stage.voices[language];
  // A mark that nobody hears tells that no person said it.
  const body = {
    model: stage.model,
    input: text,
    voice_id,
    language,
    response_format: 'wav',
    watermarking: true,
  };
  const answer = await send(stage, `${stage.url}/audio/speech`, headers, body, signal);
  const { audio_data } = (await answer.json()) as { audio_data: string };
  yield fromWav(Buffer.from(audio_data, 'base64'));
};

const RATE = 24_000;
/** https://elevenlabs.io/docs/api-reference/text-to-speech/stream */
const elevenlabs: Read = async function* (stage, text, language, signal) {
  const url = `${stage.url}/v1/text-to-speech/${stage.voices[language]}/stream?output_format=pcm_${RATE}`;
  const body = { text, model_id: stage.model, language_code: language };
  const answer = await send(stage, url, { 'xi-api-key': stage.key ?? '' }, body, signal);
  let odd: Uint8Array = new Uint8Array(0);
  for await (const chunk of answer.body!) {
    // A sample may be cut in two between two pieces.
    const bytes: Uint8Array = odd.length ? Buffer.concat([odd, chunk]) : chunk;
    const whole = bytes.length - (bytes.length % 2);
    odd = bytes.subarray(whole);
    if (whole) yield { rate: RATE, samples: toSamples(bytes.subarray(0, whole)) };
  }
};
