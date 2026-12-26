import { createECDH, createPrivateKey, type KeyObject, sign } from 'node:crypto';
import { key } from '../common/crypto.js';

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const HOURS_12 = 12 * 3600;
export interface PushKey {
  /** What a browser asks for before it gives its address. */
  public: string;
  private: KeyObject;
}

/** From the secret of the server: nothing to create, to store or to back up. */
export function pushKey(secret: string): PushKey {
  const pair = createECDH('prime256v1');
  pair.setPrivateKey(key(secret, 'push'));
  const point = pair.getPublicKey();
  const [d, x, y] = [pair.getPrivateKey(), point.subarray(1, 33), point.subarray(33)].map((b) =>
    b.toString('base64url'),
  );
  return {
    public: point.toString('base64url'),
    private: createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d, x, y }, format: 'jwk' }),
  };
}

/**
 * Wakes a browser (RFC 8030), signed so that only we can (RFC 8292). Without a body: Google, Apple or Mozilla learn
 * that something happens, and never who calls.
 */
export function pushHeaders(endpoint: string, own: PushKey, contact: string, now = Date.now()) {
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + HOURS_12, sub: contact };
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode(claims)}`;
  const signature = sign('sha256', Buffer.from(unsigned), { key: own.private, dsaEncoding: 'ieee-p1363' });
  return {
    Authorization: `vapid t=${unsigned}.${signature.toString('base64url')}, k=${own.public}`,
    // Nobody rings any more after that.
    TTL: '30',
    Urgency: 'high',
    'Content-Length': '0',
  };
}
