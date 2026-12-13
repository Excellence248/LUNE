import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain JavaScript module used by the backup scripts
import { createLockedWriter, lockBuffer, unlockBuffer } from '../scripts/lib/backup-crypto.mjs';

const dir = mkdtempSync(join(tmpdir(), 'lune-backup-test-'));
const PASS = 'correct horse battery staple';
const secret = 'member@example.com $2b$12$passwordhash {"private":"message"}';

test('a locked file opens with the right passphrase and nothing readable is stored', async () => {
  const file = join(dir, 'a.enc');
  await lockBuffer(file, Buffer.from(secret), PASS);
  assert.ok(!readFileSync(file).includes('member@example.com'), 'the plain text must not appear in the file');
  assert.equal((await unlockBuffer(file, PASS)).toString(), secret);
});

test('many writes and a large file round-trip exactly', async () => {
  const file = join(dir, 'big.enc');
  const writer = createLockedWriter(file, PASS);
  const pieces: Buffer[] = [];
  for (let i = 0; i < 200; i++) { const piece = Buffer.alloc(50_000, i % 251); pieces.push(piece); await writer.write(piece); }
  await writer.finish();
  assert.ok((await unlockBuffer(file, PASS)).equals(Buffer.concat(pieces)));
});

test('the wrong passphrase is refused', async () => {
  const file = join(dir, 'b.enc');
  await lockBuffer(file, Buffer.from(secret), PASS);
  await assert.rejects(unlockBuffer(file, 'a different passphrase!'), /Wrong passphrase|damaged/);
});

test('a changed byte is detected, so a damaged backup is never trusted', async () => {
  const file = join(dir, 'c.enc');
  await lockBuffer(file, Buffer.from(secret), PASS);
  const bytes = readFileSync(file);
  bytes[bytes.length - 20] ^= 1;
  writeFileSync(file, bytes);
  await assert.rejects(unlockBuffer(file, PASS), /Wrong passphrase|damaged/);
});

test('a short passphrase is refused, and each file gets its own salt', async () => {
  assert.throws(() => createLockedWriter(join(dir, 'd.enc'), 'short'), /at least 12/);
  await lockBuffer(join(dir, 'e1.enc'), Buffer.from(secret), PASS);
  await lockBuffer(join(dir, 'e2.enc'), Buffer.from(secret), PASS);
  assert.ok(!readFileSync(join(dir, 'e1.enc')).equals(readFileSync(join(dir, 'e2.enc'))));
});
