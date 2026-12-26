import type { CallView } from '@opencall/contracts';
import { expect, it } from 'vitest';
import { cell, header, line } from './csv.js';

const call = {
  startedAt: '2026-12-15T09:05:00.000Z',
  direction: 'inbound',
  outcome: 'missed',
  missedReason: 'timeout',
  remote: '+33639981234',
  contact: { id: '1', name: '=HYPERLINK("http://x")', company: 'Dupont; "Fils"' },
  number: { id: '1', e164: '+33199001234', label: 'Accueil' },
  agent: { id: '1', name: 'Emma' },
  waitSec: 30,
  voicemailSec: 0,
  talkSec: 0,
  tags: [{ name: 'Devis' }, { name: 'Urgent' }],
  why: 'words from a model',
} as unknown as CallView;

it.each(['=1+1', '+33 1', '-2', '@SUM(A1)', '\t=1', '  =1', '＝1', '\r=1'])(
  'makes %j a plain text',
  (text) => {
    expect(cell(text).replace(/^"/, '')).toMatch(/^'/);
  },
);
it('leaves the rest alone', () => {
  expect(['Dupont', '06 39 98', 'a=b', ''].map((t) => cell(t))).toEqual(['Dupont', '06 39 98', 'a=b', '']);
  expect(cell(-3)).toBe('-3');
});
it('writes one line per call, in the time zone of the organization', () => {
  expect(line(call, 'Europe/Paris', 'fr', true)).toBe(
    `2026-12-15;10:05:00;Reçu;Manqué;Attente trop longue;0033 6 39 98 12 34;"'=HYPERLINK(""http://x"")";"Dupont; ""Fils""";Accueil;30;0;Devis, Urgent;Emma\r\n`,
  );
});
it('leaves the names of the staff out of what a model found', () => {
  expect(header('fr', false)).not.toContain('Pris par');
  expect(line(call, 'Europe/Paris', 'en', false)).not.toContain('Emma');
});
it('never writes the raw name sent by the carrier as a formula', () => {
  const evil = { ...call, remote: "=cmd|' /C calc'!A0", contact: null } as CallView;
  expect(line(evil, 'UTC', 'fr', true)).toContain(";'=cmd|");
});
