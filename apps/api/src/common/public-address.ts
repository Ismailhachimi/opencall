import { lookup } from 'node:dns/promises';
import { isPrivateAddress } from './private-address.js';

/** For an address typed by a user: it must not lead to our own network. */
export async function assertPublic(url: string) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(host, { all: true });
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new Error('This address is on a private network');
  }
}
