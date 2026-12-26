import { promises as dns, type LookupAddress, type SrvRecord } from 'node:dns';
import { isIP } from 'node:net';
import { isPrivateAddress } from './public-address.js';

export interface Names {
  addresses: (name: string) => Promise<Pick<LookupAddress, 'address'>[]>;
  services: (name: string) => Promise<Pick<SrvRecord, 'name'>[]>;
}
// A call waits for this answer.
const resolver = new dns.Resolver({ timeout: 2000, tries: 1 });
const realNames: Names = {
  addresses: (name) => dns.lookup(name, { all: true }),
  services: (name) => resolver.resolveSrv(name),
};

/**
 * Says what is wrong with a carrier's address, or null. People choose it, so it must not lead to our own network.
 * SIP also follows SRV records, so these are checked too.
 */
export async function sipHostProblem(host: string, names = realNames): Promise<'unknown' | 'private' | null> {
  const name = host.replace(/:\d+$/, '');
  const services = isIP(name)
    ? []
    : ['_sip._udp', '_sip._tcp', '_sips._tcp'].map((s) => names.services(`${s}.${name}`).catch(() => []));
  const targets = [name, ...(await Promise.all(services)).flat().map((s) => s.name)];
  const found = await Promise.all(targets.map((t) => names.addresses(t).catch(() => [])));
  const addresses = found.flat();
  if (!addresses.length) return 'unknown';
  return addresses.some((a) => isPrivateAddress(a.address)) ? 'private' : null;
}
