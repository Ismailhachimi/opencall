import {
  type AssistantContext,
  type AssistantReport,
  holdsQuote,
  languageOf,
  type NoticeLanguage,
  type RequestNote,
  requestNote,
  type TalkLine,
} from '@opencall/contracts';
import type { Message, Thinking } from '../stages/thinking.js';
import { agrees, followsQuote, maySay, onlyHeard, soundsDangerous } from './checks.js';
import { PHRASES } from './phrases.js';
import { rules } from './prompt.js';

/** One sentence to say aloud, already checked. */
export interface Sentence {
  text: string;
  /** What the model will read later as its own words. */
  line: string;
  from?: TalkLine['from'];
}
/**
 * The answer to one sentence of the caller. It is prepared while we still wonder whether they have finished: nothing
 * it brings changes the conversation before `keep`.
 */
export interface Reply {
  sentences: AsyncIterable<Sentence>;
  keep: () => void;
}

/** What is said and understood, without any sound. The model proposes; this decides. */
export class Conversation {
  language: NoticeLanguage;
  over: 'done' | 'voicemail' | null = null;
  note: RequestNote | null = null;
  danger = false;
  confirmed = false;
  readonly unanswered: string[] = [];
  readonly lines: TalkLine[] = [];
  private readonly history: Message[] = [];
  private readonly system: string;
  /** We have read the request back and wait for a yes. */
  private asked = false;
  private recaps = 0;

  constructor(
    private readonly context: AssistantContext,
    private readonly thinking: Thinking,
    private readonly sinceStart: () => number,
  ) {
    this.language = context.language;
    this.system = rules(context);
  }

  get say() {
    return PHRASES[this.language];
  }
  private get heard() {
    return this.lines
      .filter((l) => l.who === 'caller')
      .map((l) => l.text)
      .join(' ');
  }

  reply(text: string, signal: AbortSignal): Reply {
    let waiting: (() => void)[] | null = [];
    /** Now if the answer is kept, else when it is. */
    const then = (change: () => void) => (waiting ? waiting.push(change) : change());
    then(() => {
      this.language = languageOf(text) ?? this.language;
      this.lines.push({ who: 'caller', text, atMs: this.sinceStart() });
      this.history.push({ role: 'user', text });
    });
    return {
      sentences: this.answer(text, then, signal),
      keep: () => {
        for (const change of waiting ?? []) change();
        waiting = null;
      },
    };
  }

  private async *answer(
    text: string,
    then: (change: () => void) => void,
    signal: AbortSignal,
  ): AsyncGenerator<Sentence> {
    const say = PHRASES[languageOf(text) ?? this.language];
    const heard = `${this.heard} ${text}`;
    if (!this.danger && soundsDangerous(text)) {
      then(() => {
        this.danger = true;
        this.asked = false;
        this.note ??= { want: text.slice(0, 200) };
      });
      yield ours(say.danger(this.context.emergency));
      return;
    }
    if (this.asked && agrees(text)) {
      then(() => {
        this.confirmed = true;
        this.over = 'done';
      });
      yield ours(say.passedOn);
      return;
    }
    then(() => {
      this.asked = false;
    });

    let { note } = this;
    let spoke = false;
    /** A promise may take two sentences: they are read together. */
    let said = '';
    const messages: Message[] = [...this.history, { role: 'user', text }];
    for await (const line of byLine(this.thinking.ask(this.system, messages, signal))) {
      const [, order, rest = ''] = line.match(/^\s*(SAY|FACT|UNKNOWN|NOTE|END|MESSAGE)\b[:\s]*(.*)$/) ?? [];
      if (order === 'SAY' && rest) {
        spoke = true;
        said += ` ${rest}`;
        if (maySay(said, `${heard} ${this.context.callerEnds ?? ''}`)) yield ours(rest);
        else {
          yield ours(say.noPromise);
          said = '';
        }
      } else if (order === 'FACT' || order === 'UNKNOWN') {
        spoke = true;
        const fact = order === 'FACT' ? this.fact(rest) : null;
        if (fact) yield { ...fact, text: say.fact(fact.text), line };
        else {
          const question = order === 'UNKNOWN' && rest ? rest : text;
          then(() => {
            if (this.unanswered.length < 20) this.unanswered.push(question.slice(0, 300));
          });
          yield { text: say.unknown, line: `UNKNOWN ${question}` };
        }
      } else if (order === 'NOTE') {
        const read = readNote(rest);
        if (!read) continue;
        note = onlyHeard(read, heard, this.note?.want ?? text);
        const next = note;
        then(() => {
          this.note = next;
          this.history.push({ role: 'assistant', text: `NOTE ${JSON.stringify(next)}` });
        });
      } else if (order === 'MESSAGE') {
        then(() => {
          this.over = 'voicemail';
        });
        yield ours(say.message);
        return;
      } else if (order === 'END') {
        yield this.ending(note, say, then);
        return;
      }
      // Anything else is not an instruction: nobody hears it.
    }
    if (!spoke) yield ours(say.repeat);
  }

  /** Read back until they agree, twice at most. */
  private ending(note: RequestNote | null, say: typeof this.say, then: (change: () => void) => void) {
    if (!note || this.recaps >= 2) {
      then(() => {
        this.over = 'done';
      });
      return ours(note ? say.passedOn : say.goodbye);
    }
    then(() => {
      this.asked = true;
      this.recaps++;
    });
    return ours(say.recap(note, this.context.callerEnds));
  }

  /** `number | quote | sentence`. A quote may hold bars too: it often comes from a table. */
  private fact(rest: string): Pick<Sentence, 'text' | 'from'> | null {
    const [, number, quote = '', sentence = ''] = rest.match(/^(\d+)\s*\|(.+)\|([^|]+)$/) ?? [];
    const page = this.context.pages.find((p) => p.number === Number(number));
    const proof = quote.trim();
    if (!page || proof.length > 1000 || !holdsQuote(`${page.title}\n${page.body}`, proof)) return null;
    if (!followsQuote(sentence, proof)) return null;
    return { text: sentence.trim(), from: { pageId: page.id, title: page.title, quote: proof } };
  }

  /** The caller hears this sentence now. What was prepared and never said is not in the text of the call. */
  said({ text, line, from }: Sentence) {
    this.lines.push({ who: 'us', text, atMs: this.sinceStart(), ...(from && { from }) });
    this.history.push({ role: 'assistant', text: line });
  }

  /** Time is up. */
  wrapUp(): Sentence {
    this.over = this.note ? 'done' : 'voicemail';
    return ours(`${this.say.time} ${this.note ? this.say.passedOn : this.say.message}`);
  }
  /** We hear nothing, or nothing that makes sense, for the second time. */
  giveUp(sentence: string): Sentence {
    this.over = this.note ? 'done' : 'voicemail';
    return ours(this.note ? this.say.passedOn : sentence);
  }

  get state(): Pick<AssistantReport, 'note' | 'danger' | 'confirmed' | 'unanswered' | 'lines'> {
    const { note, danger, confirmed, unanswered } = this;
    return { note, danger, confirmed, unanswered, lines: this.lines.slice(-200) };
  }
}

export const ours = (text: string): Sentence => ({ text, line: `SAY ${text}` });

function readNote(json: string): RequestNote | null {
  try {
    return requestNote.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Whole lines, as soon as each one is over. What it simply says comes sentence by sentence: the first is heard
 * sooner, and an interruption keeps only what was said.
 */
async function* byLine(pieces: AsyncIterable<string>): AsyncGenerator<string> {
  let rest = '';
  for await (const piece of pieces) {
    rest += piece;
    for (;;) {
      const [whole, line, sentence] = rest.match(/^(.*)\n|^(\s*SAY\b.*?[.!?…])[^\S\n]+(?=\S)/) ?? [];
      if (whole === undefined) break;
      yield line ?? sentence!;
      rest = line === undefined ? `SAY ${rest.slice(whole.length)}` : rest.slice(whole.length);
    }
  }
  yield rest;
}
