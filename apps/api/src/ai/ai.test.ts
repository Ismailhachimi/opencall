import { describe, expect, it } from 'vitest';
import { Ai } from './ai.js';

describe('available', () => {
  const available = (setup: object | null, spent: number) =>
    new Ai({ setup: async () => setup } as never, { spentMicros: async () => spent } as never).available('w');
  const ready = { limitMicros: 100, pausedReason: null };

  it('needs a provider, nothing to repair, and money left', async () => {
    expect(await available(ready, 99)).toBe(true);
    expect(await available(ready, 100)).toBe(false);
    expect(await available({ ...ready, pausedReason: 'key' }, 0)).toBe(false);
    expect(await available(null, 0)).toBe(false);
  });
});
