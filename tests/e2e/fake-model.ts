import { createServer, type Server } from 'node:http';

/** Written in the key: each test gets its own. */
export type Mood = 'ok' | 'bad-key' | 'slow' | 'talks';

interface Asked {
  key: string;
  system: string;
  last: string;
}
/**
 * Stands for a language model that answers bit by bit, as Anthropic does. The first word comes after half a second,
 * then about 90 tokens per second: what a small model takes. The answers are written here: no model is behind them.
 */
export class FakeModel {
  readonly asked: Asked[] = [];
  private server!: Server;

  /** `script` answers what the caller said. By default, somebody whose boiler leaks. */
  constructor(private readonly script: (said: string, turn: number) => string = boiler) {}

  of = (key: string) => this.asked.filter((a) => a.key === key);

  async start() {
    this.server = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const key = String(req.headers.authorization).replace('Bearer ', '');
      // The free check, when the key is typed: a good one that is refused later shows what a call does then.
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }));
        return;
      }
      const body = JSON.parse(raw);
      const last: string = body.messages.at(-1).content;
      this.asked.push({ key, system: body.system[0].text, last });
      const mood = key.split('.')[1] as Mood;
      if (mood === 'bad-key' || !body.stream) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'no' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type: string, data: object) =>
        res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const usage = { input_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 1500 };
      send('message_start', { message: { usage } });
      await wait(mood === 'slow' ? 15_000 : 500);
      const answer = mood === 'talks' ? SPEECH : this.script(last, body.messages.length);
      for (const word of answer.split(/(?<=[\s])/)) {
        send('content_block_delta', { delta: { type: 'text_delta', text: word } });
        await wait(14);
      }
      send('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 60 } });
      res.end();
    });
    await new Promise<void>((resolve) => this.server.listen(8195, resolve));
  }
  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }
}

const note = (rest: object) => `NOTE ${JSON.stringify({ want: 'fuite sur ma chaudière', ...rest })}`;
/** The first sentence of the caller, then their name. */
const boiler = (said: string) =>
  /fuite/.test(said)
    ? `FACT 1 | Le déplacement coûte 49 euros | Le déplacement coûte 49 euros.\n${note({ when: 'jeudi matin' })}\nEND`
    : `${note({})}\nEND`;
/** Long enough to be interrupted. */
const SPEECH = `SAY ${'Je note bien votre demande pour que notre équipe puisse la lire en arrivant. '.repeat(6)}`;
