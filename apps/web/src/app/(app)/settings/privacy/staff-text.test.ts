import { expect, it } from 'vitest';
import { staffText } from './staff-text';

const off = {
  transcription: false,
  summaries: false,
  sentiment: false,
  coaching: false,
  recordingDays: 30,
  insightDays: 180,
  coachingDays: 90,
  privacyContact: null,
};
const sales = { label: 'Ventes', recordMode: 'sample' as const, recordPercent: 10 };

it('tells the staff what is switched on, and nothing else', () => {
  const text = staffText('fr', { ...off, transcription: true, summaries: true }, [sales]);
  expect(text).toContain('Ventes : 10 % des appels, tirés au hasard');
  expect(text).toContain('transcrit les appels');
  expect(text).toContain('résumés 180 jours');
  expect(text).not.toContain('conseils');
  expect(text).not.toContain('satisfait');
});
it('says so when nothing is recorded', () => {
  const none = { ...sales, recordMode: 'off' as const };
  for (const text of [staffText('fr', off, [none]), staffText('en', off, [none])]) {
    expect(text).not.toContain('Ventes');
    expect(text).toMatch(/aucune conversation|no conversation/);
  }
});
it('never names the technology in fashion', () => {
  const all = { ...off, transcription: true, summaries: true, sentiment: true, coaching: true };
  for (const language of ['fr', 'en'] as const) {
    expect(staffText(language, all, [sales])).not.toMatch(/\b(IA|AI|score|insight)\b|intelligen/i);
  }
});
