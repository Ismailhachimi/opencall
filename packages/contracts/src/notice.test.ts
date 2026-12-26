import { describe, expect, it } from 'vitest';
import { incomingNotice, readyMadeNotice, spokenNotice, tellsTranscription } from './notice.js';

describe('incomingNotice', () => {
  const facts = { company: 'Acme & Fils (Paris)', transcribed: false, site: null, greeting: true };
  it('names transcription only when it happens', () => {
    for (const language of ['fr', 'en'] as const) {
      expect(tellsTranscription(incomingNotice(language, facts))).toBe(false);
      expect(tellsTranscription(incomingNotice(language, { ...facts, transcribed: true }))).toBe(true);
      expect(tellsTranscription(spokenNotice(language, false))).toBe(false);
      expect(tellsTranscription(spokenNotice(language, true))).toBe(true);
    }
  });
  it('is recognized as ours in every form, and only then', () => {
    for (const language of ['fr', 'en'] as const)
      for (const transcribed of [true, false])
        for (const greeting of [true, false])
          for (const site of ['acme.example', null]) {
            const text = incomingNotice(language, { ...facts, transcribed, greeting, site });
            expect(readyMadeNotice(text)).toBe(language);
            expect(readyMadeNotice(`${text} Merci.`)).toBeNull();
          }
    expect(readyMadeNotice('This call may be recorded.')).toBeNull();
    expect(readyMadeNotice(null)).toBeNull();
  });
});
