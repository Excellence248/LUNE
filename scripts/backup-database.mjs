// A full copy of the database on your own computer, as one file per table (JSON lines). Run it the moment the
// database answers again, BEFORE changing anything else:
//
//   node --env-file=.env.local scripts/backup-database.mjs
//
// It only READS. It writes to backups/<date>/ (ignored by git: it holds members' data and password hashes, so keep
// that folder private and never upload it). Pictures, voice notes and videos stored in the database are included
// as base64. A manifest.json lists every table with its row count so a restore can be checked.
import { createHash } from 'node:crypto';
import { mkdirSync, createWriteStream, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Run with: node --env-file=.env.local scripts/backup-database.mjs');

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
  const file = `${dir}/${s}.${t}.jsonl`;
  const out = createWriteStream(file);
  const hash = createHash('sha256');
  let count = 0;
  const cursorName = `c${index++}`;
  await client.query(`declare ${cursorName} no scroll cursor for select * from "${s}"."${t}"`);
  for (;;) {
    const { rows } = await client.query(`fetch 500 from ${cursorName}`);
    if (!rows.length) break;
    for (const row of rows) {
      const line = JSON.stringify(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, encode(v)]))) + '\n';
      hash.update(line);
      if (!out.write(line)) await once(out, 'drain');
      count += 1;
    }
  }
  await client.query(`close ${cursorName}`);
  out.end();
  await once(out, 'finish');
  manifest.tables[`${s}.${t}`] = { rows: count, sha256: hash.digest('hex') };
  console.log(`${s}.${t}: ${count} rows`);
}
await client.query('commit');
await client.end();

// The table structure is not in these files: it is rebuilt from neon/migrations when restoring.
writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2));
console.log(`\nDone: ${Object.keys(manifest.tables).length} tables saved in ${dir}`);
