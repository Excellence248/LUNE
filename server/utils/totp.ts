import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from 'node:crypto';

/*
 * The six-digit codes an authenticator app shows (RFC 6238: SHA-1, 30 seconds), and backup codes for a lost phone.
 * No server import, so it can be tested on its own (tests/two-step.test.ts).
 */
const STEP_SECONDS = 30;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const base32 = (bytes: Uint8Array) => {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map(part => BASE32[Number.parseInt(part.padEnd(5, '0'), 2)]).join('');
};
const fromBase32 = (text: string) => {
  const bits = [...text].map(char => BASE32.indexOf(char).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map(part => Number.parseInt(part, 2)));
};

export const newSecret = () => base32(randomBytes(20));

export const codeAt = (secret: string, step: number) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};

/**
 * The time step `code` belongs to, or null. One step early or late is fine (phone clocks drift), but never a step
 * that was already used: someone reading the code over a shoulder can't use it again.
 */
export const matchCode = (secret: string, code: string, lastUsed: number, now = Date.now()) => {
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  for (const step of [current, current - 1, current + 1]) if (step > lastUsed && codeAt(secret, step) === code) return step;
  return null;
};

export const setupLink = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`Lune:${account}`)}?secret=${secret}&issuer=Lune`;

const READABLE = 'abcdefghjkmnpqrstuvwxyz23456789'; // nothing that looks like something else
/** Ten codes like "k7mq-2xwp-9acd", each good for one sign-in. */
export const newBackupCodes = () =>
  Array.from({ length: 10 }, () => Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? '-' : '') + READABLE[randomInt(READABLE.length)]).join(''));
/** Too random to guess (about 59 bits), so a plain hash is enough. */
export const hashBackupCode = (profileId: string, code: string) =>
  createHash('sha256').update(`${profileId}:${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`).digest('hex');

/*
 * With SESSION_SECRET set, setup keys are stored encrypted. Without it they are stored as they are: a key made from
 * DATABASE_URL would lock everyone out the day the database password changes.
 */
const key = () => (process.env.SESSION_SECRET ? createHash('sha256').update(`lune-two-step:${process.env.SESSION_SECRET}`).digest() : null);
export const seal = (secret: string) => {
  const k = key();
  if (!k) return `plain:${secret}`;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  return `v1:${Buffer.concat([iv, cipher.update(secret, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url')}`;
};
/** null if it can't be read any more (SESSION_SECRET changed): only backup codes work then. */
export const unseal = (stored: string) => {
  if (stored.startsWith('plain:')) return stored.slice(6);
  const k = key();
  if (!k) return null;
  try {
    const data = Buffer.from(stored.slice(3), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', k, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('utf8');
  } catch { return null; }
};
