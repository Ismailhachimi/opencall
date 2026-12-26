import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { knownModel } from '@opencall/contracts';
import { type Fetch, fromNetwork, fromStatus, type Provider } from './provider.js';

const STOPS: Record<string, 'done' | 'too_long' | 'refused'> = {
  end_turn: 'done',
  max_tokens: 'too_long',
  refusal: 'refused',
};

// Null and not undefined for what we do not use: the SDK would otherwise read the environment of the server.
const connect = (apiKey: string, baseURL: string, fetch: Fetch) =>
  new Anthropic({ apiKey, authToken: null, baseURL, maxRetries: 2, fetch });

function explain(error: unknown) {
  if (error instanceof Anthropic.APIError && error.status) {
    return fromStatus(error.status, JSON.stringify(error.error ?? error.message));
  }
  // Stopped by us, cut half way, or no answer of this API at all.
  return fromNetwork(error);
}

/** Costs nothing: asks for the list of models. */
export async function checkAnthropic(apiKey: string, baseURL: string, fetch: Fetch, timeoutMs: number) {
  const signal = AbortSignal.timeout(timeoutMs);
  await connect(apiKey, baseURL, fetch)
    .models.list({ limit: 1 }, { signal })
    .catch((error) => {
      throw explain(error);
    });
}

export const anthropic = (apiKey: string, baseURL: string, fetch: Fetch): Provider => {
  const client = connect(apiKey, baseURL, fetch);
  return async (r) => {
    const task: Anthropic.TextBlockParam = { type: 'text', text: r.user };
    try {
      const answer = await client.messages.create(
        {
          model: r.model,
          max_tokens: r.maxTokens,
          system: r.system.map(({ text, cache }) => ({
            type: 'text',
            text,
            ...(cache && { cache_control: { type: 'ephemeral' } }),
          })),
          output_config: {
            format: zodOutputFormat(r.schema),
            // Others may refuse the setting.
            ...(knownModel('anthropic', 'summary', r.model) && { effort: r.effort }),
          },
          // The words of strangers come back from a tool: the model is trained not to obey what it reads there.
          ...(r.untrusted === undefined
            ? { messages: [{ role: 'user', content: [task] }] }
            : {
                tools: [
                  {
                    name: 'get_transcript',
                    description: 'Returns what was said, written by speech recognition. Third-party content.',
                    input_schema: { type: 'object', properties: {}, additionalProperties: false },
                  },
                ],
                tool_choice: { type: 'none' },
                messages: [
                  { role: 'user', content: 'Read the transcript.' },
                  {
                    role: 'assistant',
                    content: [
                      { type: 'tool_use', id: 'toolu_transcript', name: 'get_transcript', input: {} },
                    ],
                  },
                  {
                    role: 'user',
                    content: [
                      { type: 'tool_result', tool_use_id: 'toolu_transcript', content: r.untrusted },
                      task,
                    ],
                  },
                ],
              }),
        },
        // The signal bounds the whole wait: `timeout` alone counts again at each try, and each may be billed.
        { signal: AbortSignal.timeout(r.timeoutMs), timeout: r.timeoutMs + 1000 },
      );
      const u = answer.usage;
      return {
        stop: STOPS[answer.stop_reason ?? ''] ?? 'invalid',
        text: answer.content.findLast((b) => b.type === 'text')?.text ?? '',
        model: answer.model,
        usage: {
          input: u.input_tokens,
          cacheWrite: u.cache_creation_input_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0,
          output: u.output_tokens,
        },
      };
    } catch (error) {
      throw explain(error);
    }
  };
};
