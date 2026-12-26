import { expect, it } from 'vitest';
import { atLeast, ROLES } from './index.js';

it('each role includes the ones below it, and nothing above', () => {
  expect(ROLES.filter((r) => atLeast(r, 'agent'))).toEqual(['owner', 'admin', 'supervisor', 'agent']);
  expect(ROLES.filter((r) => atLeast(r, 'supervisor'))).toEqual(['owner', 'admin', 'supervisor']);
  expect(ROLES.filter((r) => atLeast(r, 'owner'))).toEqual(['owner']);
  expect(atLeast(undefined, 'agent')).toBe(false);
});
