import { createServer, type Server } from 'node:http';
import { type Fault, faultOf, understand, write } from './fake-ai';

type Service = 'openai' | 'mistral' | 'elevenlabs';
interface Asked {
  service: Service;
  key: string;
  what: 'text' | 'speech' | 'voice';
  /** The name of the model, and for a voice its id and its words. */
  model: string;
  voice?: string;
  text?: string;
}
/** What it hears in every recording: nothing here listens. */
export const HEARD = {
  openai: 'une phrase courte',
  mistral: 'Bonjour, je voudrais un devis.',
  elevenlabs: 'Bonjour je rappelle pour la commande',
};
/** The pitch of its voices, to know them from the tones of the tests. */
export const VOICE_HZ = 700;
const VOICES = [
  { voice_id: 'voice-paul', name: 'Paul', labels: { language: 'en', gender: 'male', accent: 'british' } },
  { voice_id: 'voice-lea', name: 'Léa', labels: { language: 'fr', gender: 'female', descriptive: 'warm' } },
];

/** One second of sound, as a WAV file. */
function tone(rate = 16_000) {
  const wav = Buffer.alloc(44 + rate * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + rate * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(rate * 2, 40);
  for (let i = 0; i < rate; i++) {
    wav.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * VOICE_HZ * i) / rate)), 44 + i * 2);
  }
  return wav;
}

/**
 * Stands for OpenAI, Mistral and ElevenLabs, each under its own address, with the requests and the answers of their
 * documentation. Claude has its own: fake-ai.ts. Never a real service, so never a cent.
 */
export class FakeModels {
  readonly asked: Asked[] = [];
  private server!: Server;
  of = (key: string, what?: Asked['what']) =>
    this.asked.filter((a) => a.key === key && (!what || a.what === what));

  async start() {
    this.server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const [, service, path] = req.url!.match(/^\/(\w+)([^?]*)/) as unknown as [string, Service, string];
      const key = String(req.headers['xi-api-key'] ?? req.headers.authorization).replace('Bearer ', '');
      const json = (status: number, data: object) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      const sound = () => {
        res.writeHead(200, { 'content-type': 'audio/wav' });
        res.end(tone());
      };
      // The address of a sample is public, and the key does not go there.
      if (path === '/sample.wav') return sound();
      const fault = faultOf(key);
      const listing = req.method === 'GET';
      if (fault === 'bad-key' || (fault === 'revoked' && !listing)) {
        return json(
          401,
          service === 'elevenlabs'
            ? {
                detail: { type: 'authentication_error', code: 'invalid_api_key', message: 'Invalid API key' },
              }
            : { error: { message: 'Incorrect API key provided', code: 'invalid_api_key' } },
        );
      }
      const asked = (a: Omit<Asked, 'service' | 'key'>) => this.asked.push({ service, key, ...a });
      const form = async () => {
        const type = { 'content-type': req.headers['content-type']! };
        return new Response(body, { headers: type }).formData();
      };
      switch (`${service} ${path}`) {
        case 'openai /models':
        case 'mistral /models':
          return json(200, { object: 'list', data: [] });
        case 'openai /chat/completions':
        case 'mistral /chat/completions':
          return json(200, this.write(body.toString(), key, fault, asked));
        case 'openai /audio/transcriptions': {
          asked({ what: 'speech', model: String((await form()).get('model')) });
          return json(200, { text: HEARD.openai, usage: { type: 'duration', seconds: 2 } });
        }
        case 'mistral /audio/transcriptions': {
          const sent = await form();
          if (sent.get('timestamp_granularities') !== 'segment') return json(400, { detail: 'segment only' });
          asked({ what: 'speech', model: String(sent.get('model')) });
          const text = HEARD.mistral;
          return json(200, {
            text,
            language: null,
            segments: [{ text, start: 0.2, end: 2 }],
            usage: { prompt_audio_seconds: 5 },
          });
        }
        case 'mistral /audio/speech': {
          const { model, input, voice_id } = JSON.parse(body.toString());
          asked({ what: 'voice', model, voice: voice_id, text: input });
          return json(200, { audio_data: tone().toString('base64') });
        }
        case 'elevenlabs /v2/voices':
          return json(200, { voices: VOICES, has_more: false, next_page_token: null });
        case 'elevenlabs /v1/user/subscription':
          return json(200, { tier: 'starter', character_count: 10, character_limit: 30_000 });
        case 'elevenlabs /v1/speech-to-text': {
          asked({ what: 'speech', model: String((await form()).get('model_id')) });
          const text = HEARD.elevenlabs;
          const words = text.split(' ').map((word, i) => ({
            text: word,
            start: 0.3 + i / 3,
            end: 0.6 + i / 3,
            type: 'word',
            logprob: -0.01,
          }));
          return json(200, { language_code: 'fra', language_probability: 0.99, text, words });
        }
      }
      const voice = path.match(/\/v1\/(voices|text-to-speech)\/([\w-]+)$/);
      const found = VOICES.find((v) => v.voice_id === voice?.[2]);
      if (service !== 'elevenlabs' || !found) return json(404, { detail: { code: 'not_found' } });
      if (voice![1] === 'voices') {
        return json(200, { ...found, preview_url: `http://${req.headers.host}/elevenlabs/sample.wav` });
      }
      const { text, model_id } = JSON.parse(body.toString());
      asked({ what: 'voice', model: model_id, voice: found.voice_id, text });
      return sound();
    });
    await new Promise<void>((resolve) => this.server.listen(8193, resolve));
  }
  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }

  private write(raw: string, key: string, fault: Fault, asked: (a: Omit<Asked, 'service' | 'key'>) => void) {
    const { model, messages, response_format } = JSON.parse(raw);
    const [system, ...others] = messages.map((m: { content: string }) => m.content) as [string, ...string[]];
    const request = understand({
      model,
      key,
      system,
      user: others.at(-1)!,
      fields: Object.keys(response_format.json_schema.schema.properties),
      transcript: others.length > 1 ? others[0]!.replace(/^<transcript>\n|\n<\/transcript>$/g, '') : '',
    });
    asked({ what: 'text', model });
    return {
      model,
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(write(request, fault)) } }],
      usage: { prompt_tokens: 4000, completion_tokens: 1000 },
    };
  }
}
