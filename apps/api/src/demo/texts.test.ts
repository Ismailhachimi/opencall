import { formatPhone, kbPath, phoneCountry, toE164 } from '@opencall/contracts';
import { describe, expect, it } from 'vitest';
import { TEXTS } from './texts.js';

const { en, fr } = TEXTS;
const SLOTS = ['product', 'quantity', 'order', 'place', 'site', 'me', 'past', 'due', 'later'];

describe.each([en, fr])('the demonstration in $language', (text) => {
  it('points every statement at a line that exists, said by the right side', () => {
    for (const script of text.scripts) {
      const voice = (line: number) => script.lines[line]?.[0];
      const { outcome, decision, next, objection, sentiment, question, chapters, advice } = script;
      expect(voice(outcome[1]), script.why).toBeDefined();
      if (decision) expect(voice(decision[1]), script.why).toBeDefined();
      if (next) expect(voice(next.line), script.why).toBe('us');
      if (objection) expect(voice(objection.line), script.why).toBe('them');
      if (objection?.answer) expect(voice(objection.answer), script.why).toBe('us');
      expect(voice(sentiment[1]), script.why).toBe('them');
      if (question) expect(voice(question.line), script.why).toBe('them');
      for (const { line } of advice) expect(voice(line), script.why).toBeDefined();
      const starts = chapters.map(([, line]) => line);
      expect(starts[0]).toBe(0);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(voice(starts.at(-1)!)).toBeDefined();
      // The first line changes when we are the ones calling: nothing may quote it.
      expect([
        outcome[1],
        next?.line,
        sentiment[1],
        question?.line,
        ...advice.map((a) => a.line),
      ]).not.toContain(0);
    }
  });

  it('refers to topics, tags, pages and gaps that exist', () => {
    for (const { topic, tag = 0, question } of text.scripts) {
      expect(text.topics[topic]).toBeDefined();
      expect(text.tags[tag]).toBeDefined();
      if (!question) continue;
      expect([question.page, question.gap].filter((n) => n !== undefined)).toHaveLength(1);
      if (question.page !== undefined) expect(text.pages[question.page]).toBeDefined();
      if (question.gap !== undefined) expect(text.gaps[question.gap]).toBeDefined();
    }
    expect(text.pages.filter((page) => page.kind === 'method')).toHaveLength(1);
    for (const page of text.pages) expect(kbPath.safeParse(page.path).success, page.path).toBe(true);
  });

  it('knows every word between braces', () => {
    const { companies, ...rest } = text;
    for (const [, slot] of JSON.stringify(rest).matchAll(/\{(\w+)\}/g)) expect(SLOTS).toContain(slot);
    for (const company of companies) expect(company).toContain('{name}');
  });

  it('gives each customer a number of the country, in the way people write it there', () => {
    const phones = Array.from({ length: 420 }, (_, i) => text.customer(i));
    expect(new Set([...phones, ...text.lines.map((l) => l.e164)]).size).toBe(422);
    for (const phone of phones) {
      expect(toE164(phone), phone).toBe(phone);
      expect(phoneCountry(phone), phone).toBe(text.country);
      expect(formatPhone(phone, text.country)).toMatch(/^0/);
    }
  });
});

it('holds as much in both languages', () => {
  for (const key of ['scripts', 'voicemails', 'pages', 'topics', 'tags', 'gaps', 'reviews'] as const)
    expect(fr[key], key).toHaveLength(en[key].length);
  for (const key of ['any', 'project'] as const) expect(fr.asides[key]).toHaveLength(en.asides[key].length);
  expect(fr.scripts.map((s) => s.topic)).toEqual(en.scripts.map((s) => s.topic));
});
