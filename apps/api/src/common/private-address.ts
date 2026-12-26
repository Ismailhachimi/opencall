import { promises as dns, type LookupAddress, lookup, type SrvRecord } from 'node:dns';
import { request as http, type IncomingMessage } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(net, bits, 'ipv4');
}
PRIVATE.addAddress('::1', 'ipv6');
PRIVATE.addAddress('::', 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6');
PRIVATE.addSubnet('fe80::', 10, 'ipv6');
PRIVATE.addSubnet('fec0::', 10, 'ipv6');
PRIVATE.addSubnet('ff00::', 8, 'ipv6');
// These carry an IPv4 address inside, which a gateway would reach.
PRIVATE.addSubnet('64:ff9b::', 96, 'ipv6');
PRIVATE.addSubnet('2002::', 16, 'ipv6');

export const isPrivateAddress = (ip: string) => {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  return PRIVATE.check(mapped ?? ip, mapped || isIP(ip) === 4 ? 'ipv4' : 'ipv6');
};

export class PrivateAddressError extends Error {
  constructor() {
    super('This address is on a private network');
  }
}
const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');

/** Tells somebody at once that the address they type cannot work. Only `request` below protects a connection. */
export async function assertPublic(url: string) {
  const addresses = await dns.lookup(hostOf(new URL(url)), { all: true });
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new PrivateAddressError();
}

export type Forbidden = (ip: string) => boolean;
export const anywhere: Forbidden = () => false;

/**
 * The connection goes to the very address that was checked. Looking a name up twice, once to check and once to
 * connect, would let its owner answer differently the second time.
 */
const checked =
  (forbidden: Forbidden): LookupFunction =>
  (hostname, options, callback) =>
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0);
      if (addresses.some((a) => forbidden(a.address))) return callback(new PrivateAddressError(), '', 0);
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0]!.address, addresses[0]!.family);
    });

/**
 * For every address that people choose: it must not lead to our own network. Follows no redirection. The caller
 * reads the answer, within a limit, or destroys it.
 */
export async function request(
  url: URL,
  forbidden: Forbidden,
  options: {
    method?: string;
    headers: Record<string, string>;
    body?: string | Uint8Array;
    signal?: AbortSignal;
  },
): Promise<IncomingMessage> {
  // An address written as numbers is never looked up, so it is checked here.
  const host = hostOf(url);
  if (isIP(host) && forbidden(host)) throw new PrivateAddressError();
  const { body, ...rest } = options;
  return new Promise((resolve, reject) => {
    (url.protocol === 'https:' ? https : http)(
      url,
      { ...rest, agent: false, lookup: checked(forbidden) },
      resolve,
    )
      .on('error', reject)
      .end(body);
  });
}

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
