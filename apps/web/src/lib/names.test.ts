import { expect, it } from 'vitest';
import { isNamed } from './names';

it('finds a name without its accents and in any order', () => {
  for (const typed of ['', ' ', 'elodie', 'ÉLO', 'lefevre elodie', ' elodie  lef '])
    expect(isNamed('Élodie Lefèvre', typed), typed).toBe(true);
  for (const typed of ['marie', 'elodie marie']) expect(isNamed('Élodie Lefèvre', typed), typed).toBe(false);
});
