import { describe, expect, it } from 'vitest';
import { sentenceOf } from './calls.controller.js';

describe('the sentence that a search shows', () => {
  it('is whole, and holds the most words', () => {
    expect(sentenceOf('Hi there. I’ve had two \u0001invoices\u0002 for it.\n Bye.')).toBe(
      'I’ve had two \u0001invoices\u0002 for it.',
    );
    expect(sentenceOf('A \u0001red\u0002 lamp. The \u0001red\u0002 \u0001desk\u0002.')).toBe(
      'The \u0001red\u0002 \u0001desk\u0002.',
    );
  });
  it('is cut around the word when nobody wrote full stops', () => {
    const long = Array.from({ length: 60 }, (_, i) => (i === 20 ? '\u0001here\u0002' : `w${i}`)).join(' ');
    const shown = sentenceOf(long);
    expect(shown.startsWith('… w16 w17 w18 w19 \u0001here\u0002 w21 ')).toBe(true);
    expect(shown.endsWith(' w40 …')).toBe(true);
  });
});
