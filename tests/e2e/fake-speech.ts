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

function wordAt(sound: Int16Array, count: { caller: number; agent: number }) {
  let [crossings, energy] = [0, 0];
  for (let i = 1; i < sound.length; i++) {
    energy += sound[i]! ** 2;
    if (sound[i]! >= 0 !== sound[i - 1]! >= 0) crossings++;
  }
  if (Math.sqrt(energy / sound.length) < 400) return null;
  // The tones come in bursts, but a wave crosses zero twice per turn: 440 a half second, or 1000.
  const who = crossings < 660 ? 'caller' : 'agent';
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
  if (form.get('model') !== 'fake' || form.get('response_format') !== 'verbose_json') return reply(400, {});
  const input = Buffer.from(await (form.get('file') as File).arrayBuffer());
  const decode = ['-v', 'error', '-i', '-', '-ar', String(RATE), '-ac', '1', '-f', 's16le', '-'];
  const raw = execFileSync('ffmpeg', decode, { input, maxBuffer: 1e8 });
  const sound = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~1)));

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
