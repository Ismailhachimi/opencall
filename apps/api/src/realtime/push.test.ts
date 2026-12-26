import { createPublicKey, verify } from 'node:crypto';
import { expect, it } from 'vitest';
import { pushHeaders, pushKey } from './push.js';

it('signs a push so that the service of the browser can check it', () => {
  const own = pushKey('a secret of at least thirty-two characters');
  expect(pushKey('a secret of at least thirty-two characters').public).toBe(own.public);
  expect(pushKey('another secret of at least thirty-two characters').public).not.toBe(own.public);

  const now = Date.UTC(2026, 11, 26);
  const headers = pushHeaders('https://push.example/abc?x=1', own, 'https://phone.example', now);
  const [, token, k] = /^vapid t=(\S+), k=(\S+)$/.exec(headers.Authorization)!;
  expect(k).toBe(own.public);
  const [head, claims, signature] = token!.split('.');
  const point = Buffer.from(k!, 'base64url');
  expect([point.length, point[0]]).toEqual([65, 4]);
  const publicKey = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
    format: 'jwk',
  });
  const valid = verify(
    'sha256',
    Buffer.from(`${head}.${claims}`),
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature!, 'base64url'),
  );
  expect(valid).toBe(true);
  expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toEqual({
    aud: 'https://push.example',
    exp: now / 1000 + 12 * 3600,
    sub: 'https://phone.example',
  });
});
