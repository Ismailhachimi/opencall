import { expect, it } from 'vitest';
import { type Names, sipHostProblem } from './private-address.js';

const names = (addresses: Record<string, string[]>, services: Record<string, string> = {}): Names => ({
  addresses: async (name) => (addresses[name] ?? [name]).map((address) => ({ address })),
  services: async (name) => (services[name] ? [{ name: services[name] }] : []),
});

it('accepts a public carrier', async () => {
  expect(await sipHostProblem('sip.test:5060', names({ 'sip.test': ['203.0.113.5'] }))).toBeNull();
  expect(await sipHostProblem('203.0.113.5')).toBeNull();
});
it.each(['127.0.0.1', '10.1.2.3:5060', '172.20.0.4', '192.168.1.10', '169.254.169.254', '0.0.0.0'])(
  'refuses %s',
  async (host) => expect(await sipHostProblem(host)).toBe('private'),
);
it('refuses other ways to write a private address', async () => {
  expect(await sipHostProblem('localhost')).toBe('private');
  expect(await sipHostProblem('2130706433')).toBe('private');
});
it('refuses a name that leads to our network, even through one address or a service record', async () => {
  const mixed = names({ 'sip.test': ['203.0.113.5', '10.0.0.8'] });
  expect(await sipHostProblem('sip.test', mixed)).toBe('private');
  expect(await sipHostProblem('sip.test', names({ 'sip.test': ['::ffff:10.0.0.8'] }))).toBe('private');
  expect(await sipHostProblem('sip.test', names({ 'sip.test': ['fd00::1'] }))).toBe('private');
  const service = names(
    { 'sip.test': ['203.0.113.5'], 'inside.test': ['10.0.0.8'] },
    { '_sip._udp.sip.test': 'inside.test' },
  );
  expect(await sipHostProblem('sip.test', service)).toBe('private');
});
it('says when a name does not exist', async () => {
  expect(await sipHostProblem('sip.test', names({ 'sip.test': [] }))).toBe('unknown');
});
