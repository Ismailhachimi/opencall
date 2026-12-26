import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Mood } from './fake-model';
import { ok, type World } from './helpers';

const inside = (service: string, command: string[], input: string | Buffer = '') =>
  execFileSync('docker', ['exec', '-i', `opencall-e2e-${service}-1`, ...command], { input, maxBuffer: 1e8 });

/** What the caller will say, sentence by sentence, in the voice of this server. `!`: over the other voice. */
export function callerSays(world: World, sentences: string[], voice = 'fr_FR-siwis-medium') {
  const ask =
    "import sys, urllib.request as u; r = u.Request('http://127.0.0.1:5000', sys.stdin.buffer.read(), {'Content-Type': 'application/json'}); sys.stdout.buffer.write(u.urlopen(r).read())";
  for (const [i, sentence] of sentences.entries()) {
    const text = sentence.replace(/^!/, '');
    const wav = inside('tts', ['python', '-c', ask], JSON.stringify({ text, voice }));
    const file = `/recordings/turn-${world.caller.slice(1)}-${i + 1}`;
    const raw = ['-t', 'raw', '-r', '8000', '-c', '1', '-b', '16', '-e', 'signed'];
    inside('carrier-sim', ['sox', '-t', 'wav', '-', ...raw, `${file}.sln`], wav);
    if (sentence.startsWith('!')) inside('carrier-sim', ['touch', `${file}.over`]);
  }
}

/** Always closed, with a public page and an internal one, and a language model of the tests. */
export async function openAtNight(world: World, mood: Mood = 'ok') {
  await world.addNumber({ businessHours: {} });
  const { api } = world.owner;
  await ok(api.post('/api/knowledge', { data: page('tarifs.md', 'Tarifs', PRICE) }));
  await ok(
    api.post('/api/knowledge', {
      data: { ...page('marges.md', 'Marges', 'Notre marge est de 40 %.'), internal: true },
    }),
  );
  const key = await plugModel(world, mood);
  await world.configure({ assistant: 'closed' });
  return key;
}
/** `fake-model.ts`, in the place of Claude. It answers bit by bit, which the imitation of the other tests does not. */
export async function plugModel(world: World, mood: Mood) {
  const key = `${randomBytes(6).toString('hex')}.${mood}`;
  const baseUrl = 'http://host.docker.internal:8195';
  await ok(world.owner.api.put('/api/ai/keys/anthropic', { data: { baseUrl, key } }));
  return key;
}
export const PRICE = 'Le déplacement coûte 49 euros.';
const page = (path: string, title: string, body: string) => ({ path, title, body });
