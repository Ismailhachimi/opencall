import { describe, expect, it } from 'vitest';
import { Ai } from './ai.js';

describe('available', () => {
  const available = (route: object | null, left = true) =>
    new Ai({ route: async () => route } as never, null!, { left: async () => left } as never).available('w');

  it('needs a service, nothing to repair, and money left', async () => {
    expect(await available({ problem: null })).toBe(true);
    expect(await available({ problem: null }, false)).toBe(false);
    expect(await available({ problem: 'key' })).toBe(false);
    expect(await available(null)).toBe(false);
  });
});
