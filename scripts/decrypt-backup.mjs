// Checks and opens an encrypted backup made by backup-database.mjs.
//
//   node scripts/decrypt-backup.mjs backups/<date>            checks every file (wrong passphrase, damage, row counts,
//                                                             checksums). Saves nothing readable.
//   node scripts/decrypt-backup.mjs backups/<date> --out DIR  also writes the readable .jsonl files into DIR
//                                                             (DIR is inside backups-decrypted/ by default; git ignores it)
//
// The readable files hold members' private data and password hashes: delete them when you are done.
import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync, readdirSync } from 'node:fs';
import { once } from 'node:events';
import { basename } from 'node:path';
import { getPassphrase, unlockBuffer, unlockFile } from './lib/backup-crypto.mjs';

const args = process.argv.slice(2);
const dir = args.find(arg => !arg.startsWith('--'));
if (!dir) { console.error('Usage: node scripts/decrypt-backup.mjs backups/<date> [--out <folder>]'); process.exit(2); }
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? (args[outFlag + 1] ?? `backups-decrypted/${basename(dir)}`) : null;
if (outDir) mkdirSync(outDir, { recursive: true });

const passphrase = await getPassphrase({ confirm: false });
let manifest;
try { manifest = JSON.parse((await unlockBuffer(`${dir}/manifest.json.enc`, passphrase)).toString('utf8')); }
catch (error) { console.error(`\nCould not open this backup: ${error.code === 'ENOENT' ? 'manifest.json.enc was not found in that folder.' : error.message}`); process.exitCode = 1; throw new Error('stop'); }
console.log(`Backup taken ${manifest.taken_at} (Postgres ${manifest.server_version}), ${Object.keys(manifest.tables).length} tables.`);

let bad = 0;
for (const [name, expected] of Object.entries(manifest.tables)) {
  const hash = createHash('sha256');
  let rows = 0;
  const out = outDir ? createWriteStream(`${outDir}/${name}.jsonl`, { mode: 0o600 }) : null;
  try {
    for await (const chunk of unlockFile(`${dir}/${name}.jsonl.enc`, passphrase)) {
      hash.update(chunk);
      for (const byte of chunk) if (byte === 10) rows += 1;
      if (out && !out.write(chunk)) await once(out, 'drain');
    }
  } catch (error) {
    console.log(`FAIL ${name}: ${error.message}`);
    bad += 1;
    out?.destroy();
    continue;
  }
  if (out) { out.end(); await once(out, 'finish'); }
  const fine = rows === expected.rows && hash.digest('hex') === expected.sha256;
  if (!fine) bad += 1;
  console.log(`${fine ? 'ok  ' : 'FAIL'} ${name}: ${rows} rows`);
}
const extra = readdirSync(dir).filter(file => file.endsWith('.jsonl.enc') && !(file.replace(/\.jsonl\.enc$/, '') in manifest.tables));
if (extra.length) { console.log(`Note: files not listed in the manifest: ${extra.join(', ')}`); bad += 1; }
console.log(bad ? `\n${bad} problem(s). Do not rely on this backup.` : '\nEvery file opened, and every row count and checksum matches.');
process.exitCode = bad ? 1 : 0;
