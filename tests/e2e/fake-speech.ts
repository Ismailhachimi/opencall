import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';

/**
 * Stands for a speech service, with the requests of OpenAI. The real one needs 1.3 GB of memory: see speech.spec.ts.
 * It writes two words per second where it hears the voices of the tests: the person on the phone hums at 440 Hz, the
 * agent at 1000 Hz. Runs in a container made from the image of the API, which has ffmpeg.
 */
const KEY = 'e2e-only-speech-key';
const RATE = 16_000;
const HALF = RATE / 2;
// The card number is a published test number.
const SENTENCES = {
  caller:
    'bonjour je voudrais changer la date de ma livraison voici ma carte 4242424242424242 merci beaucoup',
  agent: 'bien sûr je regarde votre commande tout de suite et je vous propose un autre jour',
};

const REQUEST = 'Bonjour, j’ai une fuite sur ma chaudière, est-ce que vous pouvez passer jeudi matin ?';

const BLOCK = RATE / 100;

function wordAt(sound: Int16Array, count: { caller: number; agent: number }) {
  let [crossings, loud] = [0, 0];
  // The tones come in bursts: only the blocks with sound tell the pitch.
  for (let at = 0; at + BLOCK <= sound.length; at += BLOCK) {
    const block = sound.subarray(at, at + BLOCK);
    if (Math.sqrt(block.reduce((sum, v) => sum + v * v, 0) / BLOCK) < 400) continue;
    loud++;
    for (let i = 1; i < BLOCK; i++) if (block[i]! >= 0 !== block[i - 1]! >= 0) crossings++;
  }
  if (loud < 5) return null;
  // A wave crosses zero twice per turn: about 9 times per block at 440 Hz, 20 at 1000 Hz.
  const who = crossings / loud < 14 ? 'caller' : 'agent';
  const words = SENTENCES[who].split(' ');
  return words[count[who]++ % words.length]!;
}

createServer(async (req, res) => {
  const reply = (status: number, data: object) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  if (req.headers.authorization !== `Bearer ${KEY}`) return reply(401, { error: 'Wrong key' });
  if (req.method !== 'POST' || req.url !== '/v1/audio/transcriptions') return reply(404, {});
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const type = { 'Content-Type': req.headers['content-type']! };
  const form = await new Response(Buffer.concat(chunks), { headers: type }).formData();
  if (form.get('model') !== 'fake') return reply(400, {});
  const input = Buffer.from(await (form.get('file') as File).arrayBuffer());
  const decode = ['-v', 'error', '-i', '-', '-ar', String(RATE), '-ac', '1', '-f', 's16le', '-'];
  const raw = execFileSync('ffmpeg', decode, { input, maxBuffer: 1e8 });
  const sound = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~1)));

  // The assistant asks sentence by sentence. A long one is a request, a short one is a yes.
  if (form.get('response_format') === 'json') {
    return reply(200, { text: sound.length > 2.2 * RATE ? REQUEST : 'Oui, c’est ça.' });
  }

  const count = { caller: 0, agent: 0 };
  const words: { word: string; start: number; end: number }[] = [];
  for (let i = 0; i + HALF <= sound.length; i += HALF) {
    const word = wordAt(sound.subarray(i, i + HALF), count);
    if (word) words.push({ word, start: i / RATE, end: (i + HALF) / RATE - 0.05 });
  }
  const segments = words.length
    ? [{ start: words[0]!.start, end: words.at(-1)!.end, text: words.map((w) => w.word).join(' ') }]
    : [];
  reply(200, { text: segments[0]?.text ?? '', language: 'french', segments, words });
}).listen(8000);
