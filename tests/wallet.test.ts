import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { base58Decode, base58Encode, checkSignature, createNonce, createWalletSession, isWalletAddress, readWalletSession } from '../server/utils/wallet';

// Wallet sign-in and sessions: who gets let in. A wrong answer here is a stranger in someone's account.
process.env.SESSION_SECRET = 'test-secret-not-used-anywhere-else';

const wallet = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { address: base58Encode(raw), signMessage: (message: string) => sign(null, Buffer.from(message), privateKey).toString('base64') };
};

test('base58 round-trips', () => {
  const bytes = Uint8Array.from([0, 0, 1, 2, 3, 250, 251, 255]);
  assert.deepEqual([...base58Decode(base58Encode(bytes))], [...bytes]);
});

test('only real 32-byte Solana addresses are wallet addresses', () => {
  assert.equal(isWalletAddress(wallet().address), true);
  for (const bad of ['', 'abc', 'not a wallet', '0OIl'.repeat(10), 123, null, undefined, 'A'.repeat(50)]) assert.equal(isWalletAddress(bad), false, String(bad));
});

test('the real owner can sign in', () => {
  const w = wallet();
  const { nonce, message } = createNonce(w.address, 'lune.example');
  const result = checkSignature(w.address, nonce, w.signMessage(message), 'lune.example');
  assert.ok('nonceId' in result && result.nonceId.length > 0);
});

test('a signature from a different wallet is refused', () => {
  const owner = wallet();
  const thief = wallet();
  const { nonce, message } = createNonce(owner.address, 'lune.example');
  const result = checkSignature(owner.address, nonce, thief.signMessage(message), 'lune.example');
  assert.ok('error' in result);
});

test('a sign-in request cannot be used for another address or another site', () => {
  const a = wallet();
  const b = wallet();
  const { nonce, message } = createNonce(a.address, 'lune.example');
  assert.ok('error' in checkSignature(b.address, nonce, b.signMessage(message), 'lune.example'));
  assert.ok('error' in checkSignature(a.address, nonce, a.signMessage(message), 'phishing.example'));
});

test('a tampered or malformed sign-in request is refused', () => {
  const w = wallet();
  const { nonce, message } = createNonce(w.address, 'lune.example');
  const forged = `${nonce.split('.')[0]}.${'A'.repeat(43)}`;
  assert.ok('error' in checkSignature(w.address, forged, w.signMessage(message), 'lune.example'));
  assert.ok('error' in checkSignature(w.address, 'garbage', w.signMessage(message), 'lune.example'));
  assert.ok('error' in checkSignature(w.address, nonce, 'AAAA', 'lune.example'));
});

test('an old sign-in request has expired', (t) => {
  const w = wallet();
  const { nonce, message } = createNonce(w.address, 'lune.example');
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  Date.now = () => realNow() + 6 * 60 * 1000;
  const result = checkSignature(w.address, nonce, w.signMessage(message), 'lune.example');
  assert.ok('error' in result && /expired/i.test(result.error));
});

test('a wallet session reads back as the same member and wallet', () => {
  const token = createWalletSession('11111111-1111-4111-8111-111111111111', 'WalletAddr');
  const { issuedAt, ...session } = readWalletSession(token)!;
  assert.deepEqual(session, { profileId: '11111111-1111-4111-8111-111111111111', wallet: 'WalletAddr', sessionId: null });
  assert.ok(Math.abs(Date.now() - issuedAt) < 5000);
  assert.equal(readWalletSession(createWalletSession('me', 'WalletAddr', 'row'))?.sessionId, 'row');
});

test('a forged or edited session is refused', () => {
  const token = createWalletSession('11111111-1111-4111-8111-111111111111', 'WalletAddr');
  const [body, mac] = token.split('.');
  const edited = Buffer.from(JSON.stringify({ p: '22222222-2222-4222-8222-222222222222', w: 'WalletAddr', e: Date.now() + 1e9 })).toString('base64url');
  assert.equal(readWalletSession(`${edited}.${mac}`), null);
  assert.equal(readWalletSession(`${body}.${'A'.repeat(mac.length)}`), null);
  assert.equal(readWalletSession(undefined), null);
  assert.equal(readWalletSession('nonsense'), null);
});

test('a session expires after 30 days', (t) => {
  const token = createWalletSession('11111111-1111-4111-8111-111111111111', 'WalletAddr');
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  Date.now = () => realNow() + 31 * 86400000;
  assert.equal(readWalletSession(token), null);
});
