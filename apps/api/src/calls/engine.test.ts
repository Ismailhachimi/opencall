import { describe, expect, it } from 'vitest';
import { open, seal } from '../common/crypto.js';
import { isPrivateAddress } from '../common/private-address.js';
import { sign } from '../integrations/webhook-dispatcher.js';
import { explainSipFailure } from './engine.js';
import { pickRings } from './routing.js';

const now = new Date('2026-01-01T10:00:00Z');
const deadline = new Date('2026-01-01T10:00:30Z');
const free = [
  { id: 'recent', lastCallAt: new Date('2026-01-01T09:59:00Z') },
  { id: 'old', lastCallAt: new Date('2026-01-01T08:00:00Z') },
  { id: 'never', lastCallAt: null },
];

describe('pickRings', () => {
  it('rings everybody at once', () => {
    const pick = pickRings('all', free, new Set(), false, now, deadline);
    expect(pick.memberIds.sort()).toEqual(['never', 'old', 'recent']);
    expect(pick.expiresAt).toEqual(deadline);
  });
  it('adds only newcomers while others ring', () => {
    expect(pickRings('all', free, new Set(['old', 'never']), true, now, deadline).memberIds).toEqual([
      'recent',
    ]);
  });
  it('goes from the most to the least idle, one at a time', () => {
    expect(pickRings('longest_idle', free, new Set(), false, now, deadline).memberIds).toEqual(['never']);
    expect(pickRings('longest_idle', free, new Set(['never']), false, now, deadline).memberIds).toEqual([
      'old',
    ]);
    expect(pickRings('longest_idle', free, new Set(['never']), true, now, deadline).memberIds).toEqual([]);
  });
  it('never rings past the deadline', () => {
    const late = new Date('2026-01-01T10:00:25Z');
    expect(pickRings('longest_idle', free, new Set(), false, late, deadline).expiresAt).toEqual(deadline);
  });
});

describe('explainSipFailure', () => {
  const sip = (code: string) => ({ message: 'failed', metadata: { sip_status_code: code, sip_status: 'x' } });
  it.each([
    ['486', 'busy'],
    ['480', 'no_answer'],
    ['603', 'no_answer'],
    ['404', 'invalid_number'],
    ['503', 'failed'],
  ])('SIP %s is %s', (code, outcome) => expect(explainSipFailure(sip(code)).outcome).toBe(outcome));
  it('understands a timeout without a code', () => {
    expect(explainSipFailure(new Error('sip request timed out')).outcome).toBe('no_answer');
  });
});

describe('secrets', () => {
  it('opens only with the right key, and only if untouched', () => {
    const sealed = seal('a'.repeat(32), { token: 'x' });
    expect(open('a'.repeat(32), sealed)).toEqual({ token: 'x' });
    expect(() => open('b'.repeat(32), sealed)).toThrow();
    const touched = Buffer.from(sealed, 'base64');
    touched[touched.length - 1]! ^= 1;
    expect(() => open('a'.repeat(32), touched.toString('base64'))).toThrow();
  });
});

describe('webhooks', () => {
  it('signs the time and the body', () => {
    expect(sign('s', '{}', 1)).toMatch(/^t=1,v1=[0-9a-f]{64}$/);
    expect(sign('s', '{}', 1)).not.toBe(sign('s', '{}', 2));
  });
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.2',
    '192.168.1.1',
    '169.254.169.254',
    '::1',
    'fd00::1',
    '::ffff:10.0.0.1',
  ])('%s is private', (ip) => expect(isPrivateAddress(ip)).toBe(true));
  it.each(['8.8.8.8', '172.32.0.1', '2606:4700::1111'])('%s is public', (ip) =>
    expect(isPrivateAddress(ip)).toBe(false),
  );
});
