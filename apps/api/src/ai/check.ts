import { z } from 'zod';
import { checkAnthropic } from './anthropic.js';
import { bearer, call, callJson, ProviderError } from './provider.js';
import { fetchFor, type Route } from './router.js';

const CHECK_MS = 15_000;
const subscription = z.object({
  character_count: z.number(),
  character_limit: z.number(),
  can_extend_character_limit: z.boolean().nullish(),
});

/**
 * Asks a service for something free, to know whether it takes this key. It cannot say that every right was given to
 * the key, nor that money is left: a real try of each task does. Throws a `ProviderError`.
 */
export async function check(
  { service, key, baseUrl, publicOnly }: Pick<Route, 'service' | 'key' | 'baseUrl' | 'publicOnly'>,
  model: string | null,
): Promise<void> {
  const fetch = fetchFor({ baseUrl, publicOnly });
  const get = { headers: bearer(key), timeoutMs: CHECK_MS };
  switch (service) {
    case 'anthropic':
      // https://platform.claude.com/docs/en/api/models/list
      return checkAnthropic(key ?? '', baseUrl, fetch, CHECK_MS);
    case 'elevenlabs': {
      const asked = { ...get, headers: { 'xi-api-key': key ?? '' } };
      // https://elevenlabs.io/docs/api-reference/voices/search : needed anyway, to choose who speaks.
      await call(fetch, `${baseUrl}/v2/voices?page_size=1`, asked);
      // https://elevenlabs.io/docs/api-reference/user/subscription/get : many keys may not read it.
      const plan = await callJson(fetch, `${baseUrl}/v1/user/subscription`, asked, subscription).catch(
        () => null,
      );
      if (plan && !plan.can_extend_character_limit && plan.character_count >= plan.character_limit) {
        throw new ProviderError('Nothing left this month', 'credit', false);
      }
      return;
    }
    case 'ollama': {
      const { models } = await callJson(
        fetch,
        `${baseUrl}/api/tags`,
        get,
        z.object({ models: z.array(z.object({ name: z.string() })) }),
      );
      const known = models.some(({ name }) => name === model || name === `${model}:latest`);
      if (!known) throw new ProviderError(`${model} is not on this server`, 'model', false);
      return;
    }
    default:
      // OpenAI, Mistral and their copies.
      await call(fetch, `${baseUrl}/models`, get).catch((error: ProviderError) => {
        // The key is good, without the right to see the list. And some copies have no list.
        const good = service === 'openai' ? error.fix === 'permission' : error.fix === 'model';
        if (!good) throw error;
      });
  }
}
