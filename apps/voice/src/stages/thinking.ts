import { ASSISTANT_LIMITS, type AssistantReport, type Stage } from '@opencall/contracts';
import { agreed, safeFetch } from './fetch.js';

export interface Message {
  role: 'user' | 'assistant';
  text: string;
}
export type Tokens = Pick<AssistantReport['used'], 'input' | 'cacheWrite' | 'cacheRead' | 'output'>;
/** A language model that answers bit by bit. */
export interface Thinking {
  ask(system: string, messages: Message[], signal: AbortSignal): AsyncIterable<string>;
}

/** Long enough for three sentences and a note. */
export const MAX_TOKENS = 500;
/** Estimated high on purpose, for a server that does not count or an answer that we cut. Same rule as in the API. */
const rough = (text: string) => Math.ceil(text.length / 2);

/** Both shapes that exist: the one of Anthropic, and the one of OpenAI that everybody else copies. */
export function thinkingOf(stage: Stage, used: Tokens): Thinking {
  const read = stage.service === 'anthropic' ? anthropic : openai;
  let asked = 0;
  return {
    async *ask(system, messages, signal) {
      // The money of this call was reserved for that many.
      if (++asked > ASSISTANT_LIMITS.questions) throw new Error('Too many questions to the model');
      const turns = joined(messages);
      // Until the provider counts: it bills the question even if we hang up on it.
      const guess = { input: rough(system + turns.map((m) => m.text).join('')), output: 0 };
      let counted: Partial<Tokens> = {};
      try {
        for await (const event of read(stage, system, turns, signal)) {
          if (event.used) counted = { ...counted, ...event.used };
          if (!event.text) continue;
          guess.output += rough(event.text);
          yield event.text;
        }
      } finally {
        used.input += counted.input ?? guess.input;
        used.output += Math.max(counted.output ?? 0, guess.output);
        used.cacheWrite += counted.cacheWrite ?? 0;
        used.cacheRead += counted.cacheRead ?? 0;
      }
    },
  };
}

interface Event {
  text?: string;
  used?: Partial<Tokens>;
}
type Read = (stage: Stage, system: string, messages: Message[], signal: AbortSignal) => AsyncGenerator<Event>;

const anthropic: Read = async function* (stage, system, messages, signal) {
  const body = {
    model: stage.model,
    max_tokens: MAX_TOKENS,
    stream: true,
    // The next sentence comes in a few seconds with the same beginning.
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    // Someone is waiting on the phone. Larger models refuse this setting, and think as they want.
    ...(/haiku/.test(stage.model) && { thinking: { type: 'disabled' } }),
    messages: messages.map(({ role, text }) => ({ role, content: text })),
  };
  const headers = { Authorization: `Bearer ${stage.key ?? ''}`, 'anthropic-version': '2023-06-01' };
  for await (const event of post(stage, '/v1/messages', headers, body, signal)) {
    if (event.type === 'error') throw new Error(`The model stopped: ${JSON.stringify(event.error)}`);
    if (event.type === 'message_start') {
      const u = event.message.usage;
      yield {
        used: {
          input: u.input_tokens,
          cacheWrite: u.cache_creation_input_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0,
        },
      };
    }
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      yield { text: event.delta.text };
    }
    if (event.type === 'message_delta') {
      if (event.delta.stop_reason === 'refusal') throw new Error('The model refused to answer');
      yield { used: { output: event.usage.output_tokens } };
    }
  }
};

const openai: Read = async function* (stage, system, messages, signal) {
  const body = {
    model: stage.model,
    // OpenAI renamed this setting, and thinks for a long time unless it is told not to. The others did not follow.
    ...(stage.service === 'openai'
      ? { max_completion_tokens: MAX_TOKENS, reasoning_effort: 'low' }
      : { max_tokens: MAX_TOKENS }),
    stream: true,
    stream_options: { include_usage: true },
    messages: [
      { role: 'system', content: system },
      ...messages.map(({ role, text }) => ({ role, content: text })),
    ],
  };
  const headers = { Authorization: `Bearer ${stage.key ?? ''}` };
  for await (const event of post(stage, '/chat/completions', headers, body, signal)) {
    if (event.error) throw new Error(`The model stopped: ${JSON.stringify(event.error)}`);
    const { usage } = event;
    if (usage) {
      const cacheRead = usage.prompt_tokens_details?.cached_tokens ?? 0;
      yield { used: { input: usage.prompt_tokens - cacheRead, cacheRead, output: usage.completion_tokens } };
    }
    const text = event.choices?.[0]?.delta?.content;
    if (text) yield { text };
  }
};

/** Neither shape accepts the same person twice in a row, nor an answer before a question. */
function joined(messages: Message[]): Message[] {
  const out: Message[] = [];
  for (const { role, text } of messages) {
    const last = out.at(-1);
    if (last?.role === role) last.text += `\n${text}`;
    else if (last || role === 'user') out.push({ role, text });
  }
  return out;
}

/** Sends a question and reads the answer event by event. */
async function* post(
  stage: Stage,
  path: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
  // biome-ignore lint/suspicious/noExplicitAny: each provider has its own events, read just above.
): AsyncGenerator<any> {
  const answer = await safeFetch(stage)(`${stage.url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  await agreed('thinking', answer);
  let rest = '';
  const decoder = new TextDecoder();
  for await (const chunk of answer.body!) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop()!;
    for (const line of lines) {
      const data = line.match(/^data: ?(.*)$/)?.[1];
      if (data && data !== '[DONE]') yield JSON.parse(data);
    }
  }
}
