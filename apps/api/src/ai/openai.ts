import { z } from 'zod';
import { roughTokens } from './prices.js';
import { type Fetch, type Provider, ProviderError, type ProviderReply, parseJson, post } from './provider.js';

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
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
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

/** OpenAI, Mistral, and whoever copies `/chat/completions`. */
export const openai = (apiKey: string, baseURL: string | null, fetch: Fetch): Provider => {
  const base = (baseURL ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
  // OpenAI renamed this setting, the others did not follow.
  const limit = base.includes('://api.openai.com') ? 'max_completion_tokens' : 'max_tokens';
  const send = async (r: Parameters<Provider>[0], strict: boolean): Promise<ProviderReply> => {
    const schema = plainSchema(r.schema);
    const system = r.system.map((s) => s.text);
    if (!strict)
      system.push(`Answer with one JSON object that follows this schema:\n${JSON.stringify(schema)}`);
    const parsed = answer.safeParse(
      parseJson(
        await post(
          fetch,
          `${base}/chat/completions`,
          { Authorization: `Bearer ${apiKey}` },
          {
            model: r.model,
            [limit]: r.maxTokens,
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
          r.timeoutMs,
        ),
      ),
    );
    if (!parsed.success) throw new ProviderError('Unexpected answer', null, false, true);
    const { choices, usage, model } = parsed.data;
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
        input: usage?.prompt_tokens ?? roughTokens(system.join() + (r.untrusted ?? '') + r.user),
        cacheWrite: 0,
        cacheRead: 0,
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
