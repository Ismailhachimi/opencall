import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';

const keys = new Map<string, Buffer>();
type Use = 'carrier-credentials' | 'phone-rules' | 'push';
/** One key for each use. Kept: an erasure compares every phone number of an organization. */
export function key(secret: string, use: Use): Buffer {
  const name = `${use}:${secret}`;
  const known = keys.get(name) ?? Buffer.from(hkdfSync('sha256', secret, '', `opencall:${use}`, 32));
  keys.set(name, known);
  return known;
}

/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export function seal(secret: string, value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret, 'carrier-credentials'), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function open<T>(secret: string, sealed: string): T {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(secret, 'carrier-credentials'), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Recognizes a phone number without keeping it. Keyed, because all possible numbers can be tried in minutes. */
export function phoneHash(secret: string, workspaceId: string, e164: string): string {
  return createHmac('sha256', key(secret, 'phone-rules')).update(`${workspaceId}:${e164}`).digest('hex');
}
