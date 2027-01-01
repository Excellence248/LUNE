import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';

/*
 * Solana wallet sign-in. The server hands out a signed one-time nonce, the wallet signs a plain-text
 * message containing it (no transaction, no funds), and the server checks the ed25519 signature.
 * A successful sign-in gets an HMAC-signed session cookie naming a row in wallet_sessions, so it can be ended
 * from another device. Used nonces (wallet_nonces) stop a signed message from being replayed.
 */

export const WALLET_COOKIE = 'lune_wallet';
export const SESSION_DAYS = 30;
const NONCE_TTL_MS = 5 * 60 * 1000;
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

// SESSION_SECRET if set; otherwise derived from DATABASE_URL, which is already a server-only secret.
const secret = () => {
  const explicit = process.env.SESSION_SECRET;
  if (explicit) return explicit;
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  return createHash('sha256').update(`lune-wallet-session:${process.env.DATABASE_URL}`).digest('hex');
};

const sign = (payload: object) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret()).update(body).digest('base64url')}`;
};

const unsign = <T>(token: string | undefined): T | null => {
  const [body, mac] = token?.split('.') ?? [];
  if (!body || !mac) return null;
  const expected = createHmac('sha256', secret()).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString()) as T;
  } catch {
    return null;
  }
};

export const base58Decode = (value: string) => {
  const bytes = [0];
  for (const char of value) {
    let carry = ALPHABET.indexOf(char);
    if (carry < 0) throw new Error('Invalid base58');
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    for (; carry; carry >>= 8) bytes.push(carry & 0xff);
  }
  for (const char of value) {
    if (char !== '1') break;
    bytes.push(0);
  }
  return Buffer.from(bytes.reverse());
};

export const base58Encode = (bytes: Uint8Array) => {
  const digits: number[] = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '';
  for (const byte of bytes) {
    if (byte) break;
    out += '1';
  }
  for (let i = digits.length - 1; i >= 0; i--) out += ALPHABET[digits[i]];
  return out;
};

export const isWalletAddress = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  try {
    return base58Decode(value).length === 32;
  } catch {
    return false;
  }
};

interface NoncePayload { a: string; n: string; t: number; h: string }

const messageFor = ({ a, n, t, h }: NoncePayload) => [
  `${h} wants you to sign in to Lune with your Solana account:`,
  a,
  '',
  'Sign in to Lune. This proves wallet ownership only; it does not authorize a transaction or transfer funds.',
  '',
  `URI: https://${h}`,
  `Nonce: ${n}`,
  `Issued At: ${new Date(t).toISOString()}`,
].join('\n');

export const createNonce = (address: string, host: string) => {
  const payload: NoncePayload = { a: address, n: randomBytes(16).toString('hex'), t: Date.now(), h: host };
  return { nonce: sign(payload), message: messageFor(payload) };
};

/** Checks the nonce and signature. Returns the nonce id to mark as used, or an error message. */
export const checkSignature = (address: string, nonce: string, signatureBase64: string, host: string) => {
  const payload = unsign<NoncePayload>(nonce);
  if (!payload || payload.a !== address || payload.h !== host) return { error: 'This sign-in request is invalid. Try again.' } as const;
  if (Date.now() - payload.t > NONCE_TTL_MS) return { error: 'This sign-in request expired. Try again.' } as const;
  const signature = Buffer.from(signatureBase64, 'base64');
  if (signature.length !== 64) return { error: 'The wallet signature is invalid.' } as const;
  const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, base58Decode(address)]), format: 'der', type: 'spki' });
  if (!verify(null, Buffer.from(messageFor(payload)), key, signature)) return { error: 'The wallet signature does not match.' } as const;
  return { nonceId: payload.n } as const;
};

interface SessionPayload { p: string; w: string; e: number; s?: string }

/** `sessionId` is the sign-in's row in wallet_sessions; cookies from before that table existed have none. */
export const createWalletSession = (profileId: string, wallet: string, sessionId?: string) =>
  sign({ p: profileId, w: wallet, e: Date.now() + SESSION_DAYS * 86400000, ...(sessionId ? { s: sessionId } : {}) } satisfies SessionPayload);

export const readWalletSession = (token: string | undefined) => {
  const payload = unsign<SessionPayload>(token);
  return payload && payload.w && payload.e > Date.now() ? { profileId: payload.p, wallet: payload.w, sessionId: payload.s ?? null, issuedAt: payload.e - SESSION_DAYS * 86400000 } : null;
};

/* The second step of signing in (see twoStep.ts): a cookie that says this device gave a correct code. */
export const SECOND_STEP_COOKIE = 'lune_step2';
export const SECOND_STEP_DAYS = 30;
interface SecondStepPayload { k: 'step2'; p: string; i: string; t: number; e: number }

export const createSecondStep = (profileId: string, twoStepId: string, remember: boolean) =>
  sign({ k: 'step2', p: profileId, i: twoStepId, t: Date.now(), e: Date.now() + (remember ? SECOND_STEP_DAYS * 86400000 : 12 * 3600000) } satisfies SecondStepPayload);

/** True if this device passed the second step for this account, for the current setup, after `notBefore`. */
export const passedSecondStep = (token: string | undefined, profileId: string, twoStepId: string, notBefore = 0) => {
  const payload = unsign<SecondStepPayload>(token);
  return !!payload && payload.k === 'step2' && payload.p === profileId && payload.i === twoStepId && payload.e > Date.now() && payload.t >= notBefore;
};
