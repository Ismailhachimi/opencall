import { describe, expect, it } from 'vitest';
import { passage } from './passage.js';

const seen = (text: string) => passage(text).replaceAll('\u0001', '[').replaceAll('\u0002', ']');
const mark = (text: string) => text.replaceAll('[', '\u0001').replaceAll(']', '\u0002');

describe('what is shown of a page that was found', () => {
  it('starts at the beginning of the sentence with most of the words', () => {
    const text = `## Prix\n\nTous les prix sont hors taxes. La [pose] n’est pas comprise dans le [prix]. Un électricien facture à part.`;
    expect(seen(mark(text))).toBe(
      'La [pose] n’est pas comprise dans le [prix]. Un électricien facture à part.',
    );
  });
  it('reads Markdown like a person, line after line', () => {
    expect(seen(mark('## [Délais]\n\n- En stock : 5 jours\n1. Sur mesure : 4 semaines'))).toBe(
      '[Délais] · En stock : 5 jours · Sur mesure : 4 semaines',
    );
    expect(seen(mark('| Quantité | Remise |\n| --- | --- |\n| 10 à 49 | [12] % |'))).toBe('10 à 49, [12] %');
    expect(seen('Voir [nos prix](prix/nos-prix.md).')).toBe('Voir nos prix.');
  });
  it('says where a long sentence is cut, between two words', () => {
    const [before, after] = ['avant '.repeat(60), ' après'.repeat(60)];
    const shown = seen(mark(`${before}[mot]${after}`));
    expect(shown).toMatch(/^… avant .* \[mot\] après .* après …$/);
    expect(shown.length).toBeLessThan(175);
    expect(seen(mark(`[mot]${after}`))).toMatch(/^\[mot\] après .* …$/);
    expect(seen(mark(`${before}[mot]`))).toMatch(/^… avant .* \[mot\]$/);
  });
  it('shows the beginning when only the title was found', () => {
    expect(seen('Cinq ans, pièces et main d’œuvre.')).toBe('Cinq ans, pièces et main d’œuvre.');
    expect(seen('\n \n---\n')).toBe('');
  });
});
