import { promises as dns, type LookupAddress, type SrvRecord } from 'node:dns';
import { BlockList, isIP } from 'node:net';

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(net, bits, 'ipv4');
}
PRIVATE.addAddress('::1', 'ipv6');
PRIVATE.addAddress('::', 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6');
PRIVATE.addSubnet('fe80::', 10, 'ipv6');

export const isPrivateAddress = (ip: string) => {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  return PRIVATE.check(mapped ?? ip, mapped || isIP(ip) === 4 ? 'ipv4' : 'ipv6');
};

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
