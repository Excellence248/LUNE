import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base32, codeAt, hashBackupCode, matchCode, newBackupCodes, newSecret, seal, unseal } from '../server/utils/totp';
import { createSecondStep, createWalletSession, passedSecondStep, readWalletSession } from '../server/utils/wallet';

process.env.SESSION_SECRET = 'test-secret-not-used-anywhere-else';

test('codes match the published RFC 6238 examples', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) assert.equal(codeAt(secret, Math.floor(seconds / 30)), code);
});

test('a code works once, and only around its own half minute', () => {
  const secret = newSecret(), now = 1_800_000_000_000, step = now / 30000;
  assert.equal(matchCode(secret, codeAt(secret, step), 0, now), step);
  assert.equal(matchCode(secret, codeAt(secret, step - 1), 0, now), step - 1);
  assert.equal(matchCode(secret, codeAt(secret, step), step, now), null, 'used already');
  assert.equal(matchCode(secret, codeAt(secret, step - 3), 0, now), null, 'too old');
});

test('setup keys are stored encrypted, and unreadable with another secret', () => {
  const secret = newSecret(), stored = seal(secret);
  assert.ok(!stored.includes(secret));
  assert.equal(unseal(stored), secret);
  process.env.SESSION_SECRET = 'another';
  assert.equal(unseal(stored), null);
  process.env.SESSION_SECRET = 'test-secret-not-used-anywhere-else';
});

test('backup codes are all different and forgive how they are typed', () => {
  const codes = newBackupCodes();
  assert.equal(new Set(codes).size, 10);
  assert.equal(hashBackupCode('me', codes[0]), hashBackupCode('me', ` ${codes[0].toUpperCase().replace(/-/g, ' ')}`));
  assert.notEqual(hashBackupCode('me', codes[0]), hashBackupCode('you', codes[0]));
});

test('a remembered device counts for one account, one setup, and not from before signing out everywhere', () => {
  const token = createSecondStep('me', 'setup', true);
  assert.equal(passedSecondStep(token, 'me', 'setup'), true);
  assert.equal(passedSecondStep(token, 'you', 'setup'), false);
  assert.equal(passedSecondStep(token, 'me', 'newer setup'), false);
  assert.equal(passedSecondStep(token, 'me', 'setup', Date.now() + 1000), false);
  assert.equal(passedSecondStep(`${token}x`, 'me', 'setup'), false);
});

test('a wallet sign-in can’t stand in for a second step, or the other way round', () => {
  assert.equal(passedSecondStep(createWalletSession('me', 'wallet', 'setup'), 'me', 'setup'), false);
  assert.equal(readWalletSession(createSecondStep('me', 'setup', true)), null);
});
