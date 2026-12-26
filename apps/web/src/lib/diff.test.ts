import { expect, it } from 'vitest';
import { difference } from './diff';

const read = (before: string, after: string) =>
  difference(before, after).map(({ change, parts }) =>
    change === 'edited'
      ? parts
          .map((p) => (p.change === 'same' ? p.text : `${p.change === 'added' ? '+' : '-'}{${p.text}}`))
          .join('')
      : `${{ same: '=', added: '+', removed: '-' }[change]} ${parts[0]!.text}`,
  );

it('shows the words that changed in a line', () =>
  expect(read('Titre\nLa remise est de 8 %.\nFin', 'Titre\nLa remise est de 12 %.\nFin')).toEqual([
    '= Titre',
    'La remise est de -{8}+{12} %.',
    '= Fin',
  ]));

it('keeps apart two lines that say something else', () =>
  expect(read('Livraison en cinq jours', 'Pose par nos soins')).toEqual([
    '- Livraison en cinq jours',
    '+ Pose par nos soins',
  ]));

it('finds what was added and removed around the rest', () => {
  expect(read('a\nb\nc', 'a\nc\nd')).toEqual(['= a', '- b', '= c', '+ d']);
  expect(read('', 'a')).toEqual(['+ a']);
  expect(read('a', '')).toEqual(['- a']);
  expect(read('a\n', 'a')).toEqual(['= a']);
  expect(read('', '')).toEqual([]);
});

it('does not freeze on two very long texts', () => {
  const long = (word: string) => Array.from({ length: 5000 }, (_, i) => `${word} ${i}`).join('\n');
  const start = performance.now();
  expect(difference(long('avant'), long('après'))).not.toHaveLength(0);
  expect(performance.now() - start).toBeLessThan(2000);
});
