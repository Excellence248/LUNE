// An ENCRYPTED copy of the whole database on your own computer: one locked file per table. Run it the moment the
// database answers again, BEFORE changing anything else:
//
//   node --env-file=.env.local scripts/backup-database.mjs
//
// It asks for a passphrase (typing is hidden; you type it twice). Nothing readable is ever written to disk: each
// table is locked as it is saved. It only READS the database. Pictures, voice notes and videos kept in the database
// are included. Keep the passphrase in a password manager AND on paper: without it the backup cannot be opened,
// by anyone, ever. Never put it in this repository or in .env files.
//
// Output: backups/<date>/<schema>.<table>.jsonl.enc and manifest.json.enc (row counts and checksums).
// To store the locked files in a PRIVATE repository: node scripts/publish-backup.mjs <path to that repo's folder>
// To check or open a backup: node scripts/decrypt-backup.mjs backups/<date>
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import pg from 'pg';
import { createLockedWriter, getPassphrase, lockBuffer } from './lib/backup-crypto.mjs';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Run with: node --env-file=.env.local scripts/backup-database.mjs');
const passphrase = await getPassphrase({ confirm: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const dir = `backups/${stamp}`;
mkdirSync(dir, { recursive: true });

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
// One consistent snapshot of everything, even while members are using the app.
await client.query('begin isolation level repeatable read read only');

const tables = (await client.query(`
  select table_schema as s, table_name as t from information_schema.tables
  where table_type = 'BASE TABLE' and table_schema in ('public', 'neon_auth') order by 1, 2`)).rows;

const encode = value => {
  if (Buffer.isBuffer(value)) return { $bytea: value.toString('base64') };
  if (value instanceof Date) return { $date: value.toISOString() };
  if (typeof value === 'bigint') return { $bigint: value.toString() };
  return value;
};

const manifest = { taken_at: new Date().toISOString(), server_version: (await client.query('show server_version')).rows[0].server_version, tables: {} };
let index = 0;
for (const { s, t } of tables) {
  const writer = createLockedWriter(`${dir}/${s}.${t}.jsonl.enc`, passphrase);
  const hash = createHash('sha256');
  let count = 0;
  const cursorName = `c${index++}`;
  await client.query(`declare ${cursorName} no scroll cursor for select * from "${s}"."${t}"`);
  for (;;) {
    const { rows } = await client.query(`fetch 500 from ${cursorName}`);
    if (!rows.length) break;
    for (const row of rows) {
      const line = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, encode(v)]))) + '\n');
      hash.update(line);
      await writer.write(line);
      count += 1;
    }
  }
  await client.query(`close ${cursorName}`);
  await writer.finish();
  manifest.tables[`${s}.${t}`] = { rows: count, sha256: hash.digest('hex') };
  console.log(`${s}.${t}: ${count} rows (locked)`);
}
await client.query('commit');
await client.end();

// The table structure is not in these files: it is rebuilt from neon/migrations when restoring.
await lockBuffer(`${dir}/manifest.json.enc`, Buffer.from(JSON.stringify(manifest, null, 2)), passphrase);
console.log(`\nDone: ${Object.keys(manifest.tables).length} tables locked in ${dir}`);
console.log('Next: check it opens with   node scripts/decrypt-backup.mjs ' + dir + '   (this only checks, it does not save readable copies)');
