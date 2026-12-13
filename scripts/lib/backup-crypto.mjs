// Locking and unlocking backup files. AES-256-GCM (encryption that also detects tampering), with a key made from
// your passphrase by scrypt (deliberately slow, so guessing passphrases is slow). Each file has its own random salt
// and nonce. File layout: "LUNEBK1\n" | salt (16) | nonce (12) | encrypted bytes | tag (16).
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream, openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { once } from 'node:events';

export const MAGIC = Buffer.from('LUNEBK1\n');
const SALT = 16, NONCE = 12, TAG = 16;
export const MIN_PASSPHRASE = 12;

export const keyFrom = (passphrase, salt) => scryptSync(passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

export const checkPassphrase = passphrase => {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters (a few random words works well).`);
};

/** A writer for one locked file: write(chunk) any number of times, then finish(). Nothing readable ever reaches the disk. */
export const createLockedWriter = (path, passphrase) => {
  checkPassphrase(passphrase);
  const salt = randomBytes(SALT);
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(passphrase, salt), nonce);
  const out = createWriteStream(path, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, salt, nonce]));
  return {
    async write(chunk) { if (!out.write(cipher.update(chunk))) await once(out, 'drain'); },
    async finish() { out.write(cipher.final()); out.end(cipher.getAuthTag()); await once(out, 'finish'); },
  };
};

/** Locks a whole buffer into a file (for small files). */
export const lockBuffer = async (path, buffer, passphrase) => {
  const writer = createLockedWriter(path, passphrase);
  await writer.write(buffer);
  await writer.finish();
};

/** Streams the readable bytes of a locked file. Throws if the passphrase is wrong or the file was changed. */
export async function* unlockFile(path, passphrase) {
  const fd = openSync(path, 'r');
  let header, tag, size;
  try {
    size = fstatSync(fd).size;
    if (size < MAGIC.length + SALT + NONCE + TAG) throw new Error('This is not a Lune backup file (too short).');
    header = Buffer.alloc(MAGIC.length + SALT + NONCE);
    readSync(fd, header, 0, header.length, 0);
    tag = Buffer.alloc(TAG);
    readSync(fd, tag, 0, TAG, size - TAG);
  } finally { closeSync(fd); }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('This is not a Lune backup file.');
  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT);
  const nonce = header.subarray(MAGIC.length + SALT);
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(passphrase, salt), nonce);
  decipher.setAuthTag(tag);
  const start = header.length, end = size - TAG - 1;
  if (end >= start) for await (const chunk of createReadStream(path, { start, end })) yield decipher.update(chunk);
  try { yield decipher.final(); } catch { throw new Error('Wrong passphrase, or the file was changed or damaged.'); }
}

/** Reads a whole locked file into a buffer (for small files). */
export const unlockBuffer = async (path, passphrase) => {
  const parts = [];
  for await (const chunk of unlockFile(path, passphrase)) parts.push(chunk);
  return Buffer.concat(parts);
};

/** Asks for a passphrase without showing it. Used when BACKUP_PASSPHRASE is not set. */
export const askHidden = question => new Promise((resolve, reject) => {
  if (!process.stdin.isTTY) { reject(new Error('Set BACKUP_PASSPHRASE, or run this in a terminal where it can ask you for the passphrase.')); return; }
  process.stdout.write(question);
  let value = '';
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  const onData = char => {
    for (const ch of char) {
      if (ch === '\u0003') { process.stdin.setRawMode(false); process.exit(130); }
      if (ch === '\r' || ch === '\n') { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off('data', onData); process.stdout.write('\n'); resolve(value); return; }
      if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1); else value += ch;
    }
  };
  process.stdin.on('data', onData);
});

export const getPassphrase = async ({ confirm }) => {
  let passphrase = process.env.BACKUP_PASSPHRASE;
  if (!passphrase) {
    passphrase = await askHidden('Backup passphrase (not shown): ');
    if (confirm) {
      const again = await askHidden('Type it again: ');
      if (again !== passphrase) throw new Error('The two passphrases did not match.');
    }
  }
  checkPassphrase(passphrase);
  return passphrase;
};
