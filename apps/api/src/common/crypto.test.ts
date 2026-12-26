import * as crypto from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { open, phoneHash, seal } from './crypto.js';

/** Computed with version 0.1. */
const HASH = 'ba44bfc9016651d7a4c797e28cb43f18a41cbd1283a1960c2bbecee98b78e4ee';

vi.mock('node:crypto', async (original) => {
  const real = await original<typeof crypto>();
  return { ...real, hkdfSync: vi.fn(real.hkdfSync) };
});

it('derives each key once, whatever the number of phone numbers', () => {
  const [secret, other] = ['a'.repeat(40), 'b'.repeat(40)];
  const hashes = Array.from({ length: 1000 }, (_, i) => phoneHash(secret, 'w', `+3319900${1000 + i}`));
  expect(new Set(hashes).size).toBe(1000);
  expect(crypto.hkdfSync).toHaveBeenCalledTimes(1);
  // The rules and the credentials stored by earlier versions depend on these keys.
  expect(phoneHash(secret, 'w', '+33199001000')).toBe(HASH);
  expect(phoneHash(other, 'w', '+33199001000')).not.toBe(HASH);
  expect(open(secret, seal(secret, { password: 'x' }))).toEqual({ password: 'x' });
  expect(() => open(other, seal(secret, 1))).toThrow();
  expect(crypto.hkdfSync).toHaveBeenCalledTimes(4);
});
