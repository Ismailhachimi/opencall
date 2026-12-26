import type { InsightContent } from '@opencall/contracts';
import { describe, expect, it } from 'vitest';
import { mailLink, textLink, writeMessage } from './message';

const evidence = { recordingId: 'r', atMs: 0, voice: 'us' as const, quote: '' };
const message = (language: 'fr' | 'en', ...texts: string[]): NonNullable<InsightContent['message']> => ({
  language,
  lines: texts.map((text) => ({ text, ours: true, evidence })),
});
const facts = {
  to: 'Camille Amrani',
  from: 'Emma Laurent',
  company: 'Atelier Lumen',
  startedAt: '2026-12-22T10:00:00Z',
  now: new Date('2026-12-26T10:00:00Z'),
};

describe('the message after a call', () => {
  it('holds the promises, and nothing else that could commit us', () => {
    expect(writeMessage(message('fr', 'Je vous envoie le devis avant mardi.'), facts)).toEqual({
      subject: 'Suite à notre appel, Atelier Lumen',
      body: 'Bonjour Camille Amrani,\n\nMerci pour notre échange du 22 décembre. Comme convenu :\n\nJe vous envoie le devis avant mardi.\n\nBonne journée,\nEmma Laurent\nAtelier Lumen',
    });
    expect(
      writeMessage(message('en', 'One.', 'Two.'), { ...facts, to: '', now: new Date(facts.startedAt) }).body,
    ).toBe(
      'Hello,\n\nThank you for our call today. As agreed:\n\n- One.\n- Two.\n\nBest regards,\nEmma Laurent\nAtelier Lumen',
    );
  });
  it('opens the program of the person with every sign intact', () => {
    const link = new URL(mailLink('a.b@x.fr', 'Suite & fin ?', 'Un\nDeux + trois'));
    expect(link.pathname).toBe('a.b@x.fr');
    expect(link.searchParams.get('subject')).toBe('Suite & fin ?');
    expect(link.search).toContain('Un%0D%0ADeux%20%2B%20trois');
    expect(mailLink('x@y.fr?bcc=spy@z.fr', '', '')).not.toContain('?bcc');
    expect(textLink('+33612345678', 'à é')).toBe('sms:+33612345678?&body=%C3%A0%20%C3%A9');
  });
});
