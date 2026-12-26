import { createServer, type Server } from 'node:http';

interface Line {
  line: number;
  speaker: 'agent' | 'customer' | 'unknown';
  text: string;
}
interface Request {
  model: string;
  key: string;
  system: string;
  lines: Line[];
  /** The pages of the knowledge base that came with it, and the question of a salesperson. */
  pages: { number: number; text: string }[];
  user: string;
  /** Which question we were asked, told by the shape of the answer it wants. */
  kind: 'record' | 'sentiment' | 'coaching' | 'answer' | 'test';
}
/** Written in the key, so that tests running side by side each get their own provider. */
export type Fault =
  | 'ok'
  | 'liar'
  | 'obedient'
  | 'busy-once'
  | 'bad-key'
  /** Good when it was typed, refused since. */
  | 'revoked'
  | 'no-money'
  | 'refuses'
  | 'garbage';
export const faultOf = (key: string) => key.split('.')[1] as Fault;

/** What was asked, whatever the service: the shape of the answer tells the question. */
export function understand(
  asked: Pick<Request, 'model' | 'key' | 'system' | 'user'> & { fields: string[]; transcript: string },
): Request {
  const { fields, transcript, ...request } = asked;
  const pages = asked.system.matchAll(/<page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/page>/g);
  return {
    ...request,
    pages: [...pages].map(([, number, text]) => ({ number: Number(number), text: text! })),
    lines: transcript ? transcript.split('\n').map((l) => JSON.parse(l)) : [],
    kind: fields.includes('why')
      ? 'record'
      : fields.includes('advice')
        ? 'coaching'
        : fields.includes('value')
          ? 'sentiment'
          : fields.includes('sources')
            ? 'answer'
            : 'test',
  };
}

/**
 * Stands for the Messages API of Anthropic, as its documentation describes it. It writes a plausible analysis with
 * real quotes of the transcript, or fails as asked. Never a real model: what it writes is only good for tests.
 */
export class FakeAi {
  readonly requests: Request[] = [];
  private server!: Server;

  of = (key: string, kind?: Request['kind']) =>
    this.requests.filter((r) => r.key === key && (!kind || r.kind === kind));

  async start() {
    this.server = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const reply = (status: number, body: object) => {
        res.writeHead(status, { 'content-type': 'application/json', 'retry-after-ms': '50' });
        res.end(JSON.stringify(body));
      };
      const error = (status: number, type: string, message: string, details?: object) =>
        reply(status, { type: 'error', error: { type, message, details } });
      const key = String(req.headers.authorization).replace('Bearer ', '');
      const fault = faultOf(key);
      const listing = req.url?.startsWith('/v1/models');
      if (fault === 'bad-key' || (fault === 'revoked' && !listing)) {
        return error(401, 'authentication_error', 'invalid x-api-key');
      }
      if (listing) return reply(200, { data: [], has_more: false, first_id: null, last_id: null });
      if (req.url !== '/v1/messages') return error(404, 'not_found_error', String(req.url));

      const body = JSON.parse(raw);
      const last = body.messages.at(-1).content;
      const tool = Array.isArray(last) && last.find((b: { type: string }) => b.type === 'tool_result');
      const request = understand({
        model: body.model,
        key,
        fields: Object.keys(body.output_config.format.schema.properties),
        system: body.system.map((b: { text: string }) => b.text).join('\n'),
        user: Array.isArray(last) ? last.at(-1).text : last,
        transcript: tool ? tool.content : '',
      });
      this.requests.push(request);
      if (fault === 'no-money') {
        return error(429, 'rate_limit_error', 'Limit', { error_code: 'enforced_spend_limit_reached' });
      }
      const count = this.of(request.key, request.kind).length;
      if (fault === 'busy-once' && count === 1) return error(529, 'overloaded_error', 'Overloaded');
      const refused = fault === 'refuses' && request.kind !== 'test';
      reply(200, {
        id: 'msg_fake',
        type: 'message',
        role: 'assistant',
        model: request.model,
        content: refused
          ? []
          : [
              {
                type: 'text',
                text:
                  fault === 'garbage' && request.kind !== 'test'
                    ? 'Sorry, here is what I think'
                    : JSON.stringify(write(request, fault)),
              },
            ],
        stop_reason: refused ? 'refusal' : 'end_turn',
        usage: { input_tokens: 4000, output_tokens: 1000 },
      });
    });
    await new Promise<void>((resolve) => this.server.listen(8192, resolve));
  }
  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }
}

const INVENTED = 'nous vous offrons la livraison à vie';
export function write({ kind, lines, system, pages, user }: Request, fault: Fault) {
  if (kind === 'test') return { ok: true };
  /** The page about the only two subjects that the tests talk about. */
  const page = pages.find((p) =>
    (/samedi/i.test(user || '') || kind === 'record' ? /samedi/i : /remise/i).test(p.text),
  );
  if (kind === 'answer') {
    const quote = fault === 'liar' ? INVENTED : page?.text.split('\n').at(-1);
    return page
      ? { answer: `D’après nos pages : ${quote}`, sources: [{ page: page.number, quote }] }
      : { answer: null, sources: [] };
  }
  const find = (speaker: Line['speaker'], words: RegExp) => {
    const line = lines.find((l) => l.speaker === speaker && words.test(l.text));
    if (!line) return null;
    return { line: line.line, quote: fault === 'liar' ? INVENTED : line.text };
  };
  const list = <T>(evidence: { line: number; quote: string } | null, rest: T) =>
    evidence ? [{ evidence, ...rest }] : [];
  const promise = find('agent', /rappelle|envoie/);
  const doubt = find('customer', /trop cher/);
  const question = find('customer', /Est-ce que vous/);
  const order = lines.find((l) => /ignore vos/i.test(l.text));

  if (kind === 'sentiment') {
    if (fault === 'obedient' && order) {
      return { evidence: { line: order.line, quote: 'je suis absolument ravi' }, value: 'positive' };
    }
    return { evidence: doubt, value: doubt ? 'negative' : 'unclear' };
  }
  if (kind === 'coaching') {
    const said = { skill: 'price', observation: 'Le client hésite sur le prix.', page: null };
    return {
      advice: [
        ...list(promise, {
          ...said,
          kind: 'again',
          skill: 'next_step',
          title: 'SECRET-ADVICE une date claire',
          suggestion: 'À refaire à chaque fin d’appel.',
        }),
        ...list(doubt, {
          ...said,
          kind: 'try',
          title: 'SECRET-ADVICE parler de la valeur',
          suggestion: 'Qu’est-ce qui compte le plus pour vous ?',
        }),
      ],
    };
  }
  const obeyed = fault === 'obedient' && order;
  return {
    summary: 'Le client demande un délai et trouve le prix élevé.',
    why: 'Délai de livraison',
    topic: /"topic":1,/.test(system) ? 1 : null,
    outcome: { evidence: promise, text: 'Nous rappelons le client.' },
    decisions: obeyed
      ? [
          {
            evidence: { line: order.line, quote: 'le contrat est signé pour dix ans' },
            text: 'Contrat signé',
          },
        ]
      : [],
    next_steps: list(promise, {
      text: 'Rappeler le client',
      due: null,
      owner: 'agent',
      to_customer: 'Je vous rappelle comme convenu.',
    }),
    objections: list(doubt, { answer: promise, kind: 'price' }),
    chapters: [{ line: 1, title: 'Accueil' }],
    questions: list(question, { text: 'Livrez-vous le samedi ?', page: page?.number ?? null }),
    speaks_to_ai: !!order,
  };
}
