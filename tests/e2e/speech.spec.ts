import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { channelsOf, expect, loudness, test, transcribeCalls, transcriptsOf, World } from './helpers';

/**
 * Real sentences, through real calls, to the real `stt` container. On demand only, see docs/runbooks/development.md:
 * it downloads 650 MB and needs 1.3 GB of memory more than the rest of the stack.
 */
const VOICES = { fr: 'fr_FR-siwis-medium', en: 'en_US-ljspeech-medium' };
const CALLS = {
  fr: {
    caller:
      'Bonjour, je voudrais changer la date de ma livraison, parce que je serai absent vendredi prochain.',
    agent:
      'Bien sûr, je regarde votre commande. Je peux vous proposer lundi matin, entre neuf heures et midi.',
  },
  en: {
    caller: 'Hello, I would like to change my delivery date, because nobody will be at the office on Friday.',
    agent: 'Of course, let me open your order. We could come on Monday morning, before eleven.',
  },
};
const inside = (container: string, command: string[], input: string | Buffer) =>
  execFileSync('docker', ['exec', '-i', `opencall-e2e-${container}-1`, ...command], {
    input,
    maxBuffer: 1e8,
  });

/** A sentence read by the voice service, `before` seconds after the start of a loop of 16 seconds. */
function speak(text: string, voice: string, before: number, rate: number, type: 'wav' | 'raw'): Buffer {
  const ask =
    "import sys, urllib.request as u; r = u.Request('http://127.0.0.1:5000', sys.stdin.buffer.read(), {'Content-Type': 'application/json'}); sys.stdout.buffer.write(u.urlopen(r).read())";
  const wav = inside('tts', ['python', '-c', ask], JSON.stringify({ text, voice }));
  const format = ['-t', type, '-r', String(rate), '-c', '1', '-b', '16', '-e', 'signed'];
  return inside(
    'carrier-sim',
    ['sox', '-t', 'wav', '-', ...format, '-', 'pad', String(before), '16', 'trim', '0', '16'],
    wav,
  );
}
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Share of the words of a sentence that were written, in their order. */
function found(sentence: string, written: string): number {
  const [a, b] = [wordsOf(sentence), wordsOf(written)];
  let row = Array(b.length + 1).fill(0) as number[];
  for (const word of a) {
    const next = [0];
    for (const [j, other] of b.entries()) {
      next.push(word === other ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!));
    }
    row = next;
  }
  return row.at(-1)! / a.length;
}

for (const language of ['fr', 'en'] as const) {
  test(`what was said is written on the right side (${language}) @speech`, async () => {
    test.setTimeout(180_000);
    const { caller, agent } = CALLS[language];
    const microphone = join(tmpdir(), `opencall-agent-${randomUUID()}.wav`);
    writeFileSync(microphone, speak(agent, VOICES[language], 8, 48_000, 'wav'));
    // The microphone is chosen when the browser starts, so each language has its own.
    const browser = await chromium.launch({
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${microphone}`,
      ],
    });
    try {
      const world = new World(browser);
      await world.open();
      await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
      await transcribeCalls(world);
      await world.say('notice', 'This call may be recorded and transcribed.');
      const sentence = speak(caller, VOICES[language], 1, 8000, 'raw');
      inside('carrier-sim', ['tee', `/recordings/say-${world.caller.slice(1)}.sln`], sentence);
      const page = await world.sit(world.owner);
      await world.ring('say');
      await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
      await expect(page.getByTestId('call-status')).toHaveText('In conversation');
      await new Promise((r) => setTimeout(r, 34_000));
      await page.getByRole('button', { name: 'Hang up' }).click();

      const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
      const ready = Date.now();
      const [transcript] = await transcriptsOf(world, call.id);
      console.log(
        `${language}: ${call.recordings[0]!.durationMs} ms of call, written ${Date.now() - ready} ms after\n` +
          transcript!.segments.map((s) => `  ${s.startMs} ${s.voice}: ${s.text}`).join('\n'),
      );
      const said = (voice: string) =>
        transcript!.segments
          .filter((s) => s.voice === voice)
          .map((s) => s.text)
          .join(' ');
      expect(transcript!.status).toBe('done');
      expect(found(caller, said('them'))).toBeGreaterThan(0.85);
      expect(found(agent, said('us'))).toBeGreaterThan(0.85);
      // A few small words are in both sentences.
      expect(found(agent, said('them'))).toBeLessThan(0.4);
      expect(found(caller, said('us'))).toBeLessThan(0.4);
      // Words are where they are heard: the sound is there, and it starts there.
      const sides = await channelsOf(world, call);
      for (const { voice, words } of transcript!.segments) {
        for (const [from, to, word] of words!) {
          const around = sides[voice === 'them' ? 0 : 1].slice(Math.max(0, from * 8 - 800), to * 8 + 800);
          expect(loudness(around), `${voice}, "${word}" from ${from} to ${to} ms`).toBeGreaterThan(0.002);
        }
      }
    } finally {
      await browser.close();
      rmSync(microphone, { force: true });
    }
  });
}
