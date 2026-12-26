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
