import type { VoiceView } from '@opencall/contracts';
import { z } from 'zod';
import { anywhere } from '../common/private-address.js';
import { bearer, call, callJson, type Fetch, ProviderError, safeFetch } from './provider.js';
import { fetchFor, type Route } from './router.js';

type Ask = Route<'voice'>;
interface VoiceService {
  list: (route: Ask) => Promise<VoiceView[]>;
  /** A sentence recorded by the service itself. Costs nothing. `elsewhere`: for an address that the service gives. */
  sample: (route: Ask, id: string, elsewhere: Fetch) => Promise<Buffer>;
  say: (route: Ask, voice: string, text: string, language: 'fr' | 'en') => Promise<Buffer>;
}

const LIST_MS = 20_000;
/** A long message is ready in a few seconds. */
const SAY_MS = 60_000;
const MAX_PAGES = 3;
const words = (...parts: (string | null | undefined)[]) =>
  parts.flatMap((p) => p?.replaceAll('_', ' ').trim() || []).join(', ');
/** `en-US`, `en_us` or `en`. */
const twoLetters = (language?: string | null) =>
  language?.match(/^[a-z]{2}\b|^[a-z]{2}(?=_)/i)?.[0].toLowerCase() ?? null;

const elevenVoice = z.object({
  voice_id: z.string(),
  name: z.string().nullish(),
  preview_url: z.string().nullish(),
  labels: z.record(z.string(), z.string().nullable()).nullish(),
});
const elevenlabs: VoiceService = {
  // https://elevenlabs.io/docs/api-reference/voices/search
  async list(route) {
    const voices: VoiceView[] = [];
    let next: string | null | undefined;
    for (let page = 0; page < MAX_PAGES && (page === 0 || next); page++) {
      const query = new URLSearchParams({ page_size: '100', ...(next && { next_page_token: next }) });
      const answer = await callJson(
        fetchFor(route),
        `${route.baseUrl}/v2/voices?${query}`,
        { headers: { 'xi-api-key': route.key ?? '' }, timeoutMs: LIST_MS },
        z.object({ voices: z.array(elevenVoice), next_page_token: z.string().nullish() }),
      );
      next = answer.next_page_token;
      for (const { voice_id, name, labels } of answer.voices) {
        voices.push({
          id: voice_id,
          name: name || voice_id,
          language: twoLetters(labels?.language),
          about: words(labels?.gender, labels?.accent, labels?.descriptive ?? labels?.description),
        });
      }
    }
    return voices;
  },
  // Its sample lies at a public address, and the key does not go there.
  async sample(route, id, elsewhere) {
    const { preview_url } = await callJson(
      fetchFor(route),
      `${route.baseUrl}/v1/voices/${encodeURIComponent(id)}`,
      { headers: { 'xi-api-key': route.key ?? '' }, timeoutMs: LIST_MS },
      elevenVoice,
    );
    if (!preview_url) throw new ProviderError('This voice has no sample', null, false);
    return call(elsewhere, preview_url, { headers: {}, timeoutMs: LIST_MS });
  },
  // https://elevenlabs.io/docs/api-reference/text-to-speech/convert : it finds the language in the text.
  say: (route, voice, text) =>
    call(
      fetchFor(route),
      `${route.baseUrl}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
      {
        headers: { 'xi-api-key': route.key ?? '' },
        body: { text, model_id: route.model },
        timeoutMs: SAY_MS,
      },
    ),
};

const mistral: VoiceService = {
  // https://docs.mistral.ai/api/endpoint/audio/voices : the list is in the second version, the rest in the first.
  async list(route) {
    const { data } = await callJson(
      fetchFor(route),
      `${route.baseUrl.replace(/\/v1$/, '/v2')}/audio/voices?page_size=100`,
      { headers: bearer(route.key), timeoutMs: LIST_MS },
      z.object({
        data: z.array(
          z.object({
            id: z.string(),
            name: z.string().nullish(),
            gender: z.string().nullish(),
            languages: z.array(z.string()).nullish(),
            tags: z.array(z.string()).nullish(),
          }),
        ),
      }),
    );
    return data.map(({ id, name, gender, languages, tags }) => ({
      id,
      name: name || id,
      language: twoLetters(languages?.[0]),
      about: words(gender, ...(tags ?? []).slice(0, 2)),
    }));
  },
  sample: (route, id) =>
    call(fetchFor(route), `${route.baseUrl}/audio/voices/${encodeURIComponent(id)}/sample`, {
      headers: bearer(route.key),
      timeoutMs: LIST_MS,
    }),
  // https://docs.mistral.ai/api/endpoint/audio/speech
  async say(route, voice, text, language) {
    const { audio_data } = await callJson(
      fetchFor(route),
      `${route.baseUrl}/audio/speech`,
      {
        headers: bearer(route.key),
        // A mark that nobody hears tells that no person said it.
        body: {
          model: route.model,
          input: text,
          voice_id: voice,
          language,
          response_format: 'wav',
          watermarking: true,
        },
        timeoutMs: SAY_MS,
      },
      z.object({ audio_data: z.string() }),
    );
    return Buffer.from(audio_data, 'base64');
  },
};

export const VOICE_SERVICES: Partial<Record<Route['service'], VoiceService>> = { elevenlabs, mistral };

/** The program of this server: one voice per language, free. */
export const sayHere = (route: Pick<Ask, 'baseUrl'>, text: string, language: 'fr' | 'en') =>
  call(safeFetch(anywhere), route.baseUrl, {
    headers: {},
    body: { text, voice: language === 'fr' ? 'fr_FR-siwis-medium' : 'en_US-ljspeech-medium' },
    timeoutMs: 30_000,
  });
