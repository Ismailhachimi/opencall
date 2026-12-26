import { describe, expect, it } from 'vitest';
import {
  clean,
  fromFile,
  holdsQuote,
  languageOf,
  type PageText,
  slug,
  split,
  titleOf,
  toFile,
} from './markdown.js';

describe('files', () => {
  it('come back identical, whatever is written in the page', () => {
    const page: PageText = {
      title: 'Prix : "Pro" \\ 99 €',
      say: 'Deux lignes\net des "guillemets"',
      body: '\n---\ntitle: piège\n---\n# Un titre\n\n- a\n\n  \n',
      questions: 'Combien ?\n\n- ça coûte ?\ntitle: x',
      kind: 'method',
      internal: true,
    };
    expect(fromFile(toFile(page), 'x.md')).toEqual(page);
    const bare = { ...page, say: '', questions: '', body: '', kind: 'page' as const, internal: false };
    expect(fromFile(toFile(bare), 'x.md')).toEqual(bare);
  });

  it('written by other tools are understood', () => {
    expect(fromFile('# Nos *prix*\n\n99 € par mois', 'a/b.md')).toMatchObject({
      title: 'Nos prix',
      body: '99 € par mois',
    });
    expect(fromFile('99 € par mois', 'tarifs/mise-en-service.md').title).toBe('Mise en service');
    expect(fromFile('---\r\ntitle: Prix\r\ntags: [a, b]\r\n---\r\nTexte', 'a.md')).toMatchObject({
      title: 'Prix',
      body: 'Texte',
    });
    const foreign = '---\ntags: [a]\n---\nTexte';
    expect(fromFile(foreign, 'a.md').body, 'nothing is lost without a word').toBe(foreign);
  });

  it('have the same letters on every machine', () => {
    expect(clean('cafe\u0301\r\n\0\u0001fin\tx')).toBe('café\nfin\tx');
    expect(titleOf('_.md')).toBe('_');
    expect(slug('Prix : l’été à 99 €')).toBe('prix-l-ete-a-99');
    expect(slug('???')).toBe('page');
  });
});

describe('a long text', () => {
  const words = 'Une phrase assez longue pour compter. '.repeat(20);

  it('is cut at its headings, and never loses a word', () => {
    const text = ['Intro', ...['Un', 'Deux', 'Trois'].map((t) => `## ${t}\n${words.repeat(5)}`)].join('\n\n');
    const parts = split('Guide', text);
    expect(parts.map((p) => p.title)).toEqual(['Guide', 'Un', 'Deux', 'Trois']);
    expect(
      parts
        .map((p) => p.body)
        .join('')
        .match(/phrase/g),
    ).toHaveLength(300);
  });

  it('stays whole when it is short, or without headings', () => {
    expect(split('Guide', `## Un\n${words}\n## Deux\n${words}`)).toHaveLength(1);
    expect(split('Guide', words.repeat(20))).toHaveLength(1);
  });

  it('is cut anyway when it is too long for one page', () => {
    const parts = split('Guide', words.repeat(200));
    expect(Math.max(...parts.map((p) => p.body.length))).toBeLessThanOrEqual(8000);
    expect(parts[1]!.title).toBe('Guide (2)');
    expect(
      parts
        .map((p) => p.body)
        .join('')
        .match(/phrase/g)!.length,
    ).toBeGreaterThan(3950);
  });
});

it('tells French from English', () => {
  expect(languageOf('Quel est le prix de la formule pour les restaurants ?')).toBe('fr');
  expect(languageOf('What is the price of the plan for restaurants?')).toBe('en');
  expect(languageOf('iPad')).toBeNull();
});

describe('a quote', () => {
  const page =
    'La formule **Pro** coûte 99 € par mois.\n\n| Essai | 14 jours |\n\nL’installation est « offerte ».';

  it('is found whatever the signs around the words', () => {
    for (const quote of [
      'La formule Pro coûte 99 € par mois',
      '"la formule pro coûte 99\u00a0€"',
      'Essai | 14 jours',
      'L\'installation est "offerte"',
      '99 €',
    ]) {
      expect(holdsQuote(page, quote), quote).toBe(true);
    }
  });

  it('is refused when it is changed, cut inside a word, or proves nothing', () => {
    for (const quote of [
      'La formule Pro coûte 89 € par mois',
      '9 €',
      'La formule',
      'ormule Pro coûte',
      '',
      '1',
    ]) {
      expect(holdsQuote(page, quote), quote).toBe(false);
    }
  });
});
