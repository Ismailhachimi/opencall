import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';

const key = (secret: string) =>
  Buffer.from(hkdfSync('sha256', secret, '', 'opencall:carrier-credentials', 32));

/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export function seal(secret: string, value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function open<T>(secret: string, sealed: string): T {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Recognizes a phone number without keeping it. Keyed, because all possible numbers can be tried in minutes. */
export function phoneHash(secret: string, workspaceId: string, e164: string): string {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'opencall:phone-rules', 32));
  return createHmac('sha256', key).update(`${workspaceId}:${e164}`).digest('hex');
}
