import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { inFrench } from './errors';

it('says in French what the API answers in English', () => {
  expect(inFrench('Invalid email or password')).toBe('E-mail ou mot de passe incorrect.');
  expect(inFrench('Support: its notice must say that the call is transcribed')).toBe(
    'Support\u00a0: son annonce doit dire que l’appel est transcrit.',
  );
  expect(inFrench('12 topics at most')).toBe('12 motifs au plus.');
});
it('never hides a message that it does not know', () => {
  expect(inFrench('Something new')).toBe('Something new');
});

/** Not on a screen: read by programs, by the log, or put in other words by the page that shows them. */
const ELSEWHERE = [
  'ai/', // Settings have a sentence for each kind of failure.
  'knowledge/', // knowledge/words.ts
  'reports/lists.ts',
  'reports/sets.ts',
  'realtime/devices.ts',
];
/** Codes, words of a carrier, and one message for each role: each has its French above. */
const CODES = /^[A-Z_]+$|^Twilio: |^Only 3s can/;
it('has the French of every message that the API can show', () => {
  const root = join(import.meta.dirname, '../../../api/src');
  const missing = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.includes('.test.') && !ELSEWHERE.some((e) => f.startsWith(e)))
    .flatMap((file) =>
      [...readFileSync(join(root, file), 'utf8').matchAll(/new \w+Exception\(\s*(['`])(.+?)\1/gs)].map(
        // Any value will do in its place.
        ([, , text]) => ({ file, text: text!.replace(/\$\{[^}]*\}/g, '3') }),
      ),
    )
    .filter(({ text }) => !CODES.test(text) && inFrench(text) === text);
  expect(missing).toEqual([]);
});
