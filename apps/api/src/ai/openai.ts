import { z } from 'zod';
import { roughTokens } from './prices.js';
import {
  bearer,
  callJson,
  type Fetch,
  type Provider,
  ProviderError,
  type ProviderReply,
} from './provider.js';

const answer = z.object({
  model: z.string().optional(),
  choices: z
    .tuple([
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
      }),
    ])
    .rest(z.unknown()),
  usage: z
    .object({
      prompt_tokens: z.number(),
      completion_tokens: z.number(),
      prompt_tokens_details: z.object({ cached_tokens: z.number().nullish() }).nullish(),
    })
    .nullish(),
});

/** Servers that refused a strict schema, so that they are not asked for one at each call. */
const loose = new Set<string>();

/** JSON Schema without the limits that some servers refuse. Our own check comes after anyway. */
export function plainSchema(schema: z.ZodType): unknown {
  return JSON.parse(
    JSON.stringify(z.toJSONSchema(schema), (key, value) =>
      ['$schema', 'minimum', 'maximum'].includes(key) ? undefined : value,
    ),
  );
}

/** OpenAI, Mistral, and whoever copies `/chat/completions`. `original`: OpenAI itself. */
export const openai = (apiKey: string, baseURL: string, fetch: Fetch, original = false): Provider => {
  const base = baseURL.replace(/\/+$/, '');
  const send = async (r: Parameters<Provider>[0], strict: boolean): Promise<ProviderReply> => {
    const schema = plainSchema(r.schema);
    const system = r.system.map((s) => s.text);
    if (!strict)
      system.push(`Answer with one JSON object that follows this schema:\n${JSON.stringify(schema)}`);
    const { choices, usage, model } = await callJson(
      fetch,
      `${base}/chat/completions`,
      {
        headers: bearer(apiKey),
        body: {
          model: r.model,
          // OpenAI renamed this setting, and thinks for a long time unless it is told not to. The others did not follow.
          ...(original
            ? { max_completion_tokens: r.maxTokens, reasoning_effort: r.effort }
            : { max_tokens: r.maxTokens }),
          messages: [
            { role: 'system', content: system.join('\n\n') },
            ...(r.untrusted === undefined
              ? []
              : [{ role: 'user', content: `<transcript>\n${r.untrusted}\n</transcript>` }]),
            { role: 'user', content: r.user },
          ],
          response_format: strict
            ? { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } }
            : { type: 'json_object' },
        },
        timeoutMs: r.timeoutMs,
      },
      answer,
    );
    const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const [choice] = choices;
    const { content, refusal } = choice.message;
    return {
      stop:
        refusal || choice.finish_reason === 'content_filter'
          ? 'refused'
          : choice.finish_reason === 'length'
            ? 'too_long'
            : 'done',
      text: content ?? '',
      model: model ?? r.model,
      usage: {
        // Some servers do not count: without an estimate, the monthly limit would never be reached.
        input: usage
          ? usage.prompt_tokens - cached
          : roughTokens(system.join() + (r.untrusted ?? '') + r.user),
        cacheWrite: 0,
        cacheRead: cached,
        output: usage?.completion_tokens ?? roughTokens(content ?? ''),
      },
    };
  };
  return async (r) => {
    const id = `${base} ${r.model}`;
    if (loose.has(id)) return send(r, false);
    try {
      return await send(r, true);
    } catch (error) {
      const refused =
        error instanceof ProviderError &&
        /^HTTP 4(00|22) .*(response_format|json_schema)/s.test(error.message);
      if (!refused) throw error;
      const reply = await send(r, false);
      loose.add(id);
      return reply;
    }
  };
};
