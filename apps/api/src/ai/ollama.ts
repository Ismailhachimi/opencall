import { z } from 'zod';
import { plainSchema } from './openai.js';
import { type Provider, ProviderError, parseJson, post } from './provider.js';

const piece = z.object({
  model: z.string().optional(),
  message: z.object({ content: z.string() }),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().default(0),
  eval_count: z.number().default(0),
});

/** The last request of each server. One at a time: two would share the processor, and both would be too late. */
const turns = new Map<string, Promise<unknown>>();

/** Its own route and not the copy of OpenAI's, which cannot set the size of the context: 4K tokens by default. */
export const ollama = (baseURL: string, apiKey: string | null): Provider => {
  const url = `${baseURL.replace(/\/+$/, '')}/api/chat`;
  const ask: Provider = async (r) => {
    const messages = [
      { role: 'system', content: r.system.map((s) => s.text).join('\n\n') },
      ...(r.untrusted === undefined
        ? []
        : [{ role: 'user', content: `<transcript>\n${r.untrusted}\n</transcript>` }]),
      { role: 'user', content: r.user },
    ];
    const length = messages.reduce((sum, m) => sum + m.content.length, 0);
    const text = await post(
      url,
      apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      {
        model: r.model,
        messages,
        // Word by word, because Node gives up on an answer whose first byte takes more than five minutes.
        stream: true,
        format: plainSchema(r.schema),
        // Memory grows with the context: the small one whenever the call fits in it.
        options: { num_ctx: length / 2.5 + r.maxTokens <= 8192 ? 8192 : 16_384, num_predict: r.maxTokens },
        // Gives the memory back to the calls.
        keep_alive: 0,
      },
      r.timeoutMs,
    );
    const pieces = z.array(piece).min(1).safeParse(text.trim().split('\n').map(parseJson));
    if (!pieces.success) throw new ProviderError(`Unexpected answer: ${text.slice(-300)}`, null, true);
    const last = pieces.data.at(-1)!;
    return {
      stop: last.done_reason === 'length' ? 'too_long' : 'done',
      text: pieces.data.map((p) => p.message.content).join(''),
      model: last.model ?? r.model,
      usage: { input: last.prompt_eval_count, cacheWrite: 0, cacheRead: 0, output: last.eval_count },
    };
  };
  return (r) => {
    const mine = (turns.get(url) ?? Promise.resolve()).then(() => ask(r));
    turns.set(
      url,
      mine.catch(() => {}),
    );
    return mine;
  };
};
