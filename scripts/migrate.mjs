/*
 * Brings the live database up to date as part of a deploy. Off unless the Vercel project has AUTO_MIGRATE=1, and then only
 * for production builds. Each file in neon/migrations that hasn't run yet runs once, in order, inside a transaction: it
 * applies completely or not at all. If one fails the build stops, so the site that is live now simply stays up.
 *
 *   node scripts/migrate.mjs          during a build (does nothing unless switched on)
 *   node scripts/migrate.mjs --check  says what would run, changes nothing
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const check = process.argv.includes('--check');
const on = process.env.AUTO_MIGRATE === '1' && process.env.VERCEL_ENV === 'production';
if (!check && !on) process.exit(0);

const say = text => console.log(`[migrate] ${text}`);
const stop = text => { console.error(`[migrate] ${text}`); process.exit(1); };
const address = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!address) stop('DATABASE_URL is not set.');

const folder = fileURLToPath(new URL('../neon/migrations/', import.meta.url));
// The first six (20261110_*) are not in alphabetical order, but every existing database has them already.
const files = readdirSync(folder).filter(name => name.endsWith('.sql')).sort();

// Databases set up by hand before this script existed: how to tell which files they already have. Everything up to BASE
// went in together with the version of the site that is live; the later ones are looked up one by one.
const BASE = { file: '20261213_appeals.sql', table: 'public.appeals' };
const KNOWN = { '20270101_articles.sql': 'public.articles', '20270102_spaces.sql': 'public.spaces_scheduled', '20270103_security_feed_recordings.sql': 'public.wallet_sessions', '20270104_team_follows.sql': 'public.team_follows' };

const { default: pg } = await import('pg');
// A lock needs one steady connection, which Neon's pooled address doesn't give.
const url = new URL(address);
url.hostname = url.hostname.replace('-pooler.', '.');
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 20_000 });
const exists = async name => (await db.query('select to_regclass($1) is not null as yes', [name])).rows[0].yes;

try {
  await db.connect();
  // Several Vercel projects build from this repository at once: the others wait here, then find nothing left to do.
  if (!check) await db.query("set lock_timeout = '5min'; select pg_advisory_lock(7203141)");

  const done = new Set();
  if (await exists('lune_private.schema_migrations')) {
    for (const row of (await db.query('select file from lune_private.schema_migrations')).rows) done.add(row.file);
  } else {
    if (!(await exists(BASE.table))) throw new Error(`This database is older than ${BASE.file} or empty. Run the files in neon/migrations by hand up to that one first.`);
    for (const file of files) if (file <= BASE.file || (KNOWN[file] && await exists(KNOWN[file]))) done.add(file);
    if (!check) {
      await db.query('begin; create schema if not exists lune_private; create table lune_private.schema_migrations (file text primary key, applied_at timestamptz not null default now())');
      await db.query('insert into lune_private.schema_migrations (file) select unnest($1::text[])', [[...done]]);
      await db.query('commit');
      say(`First run: ${done.size} files were already in this database.`);
    }
  }

  const todo = files.filter(file => !done.has(file));
  if (!todo.length) say('The database is up to date.');
  for (const file of todo) {
    if (check) { say(`Would run ${file}`); continue; }
    say(`Running ${file}…`);
    // Some files carry their own begin/commit; taken out so that the file and the note that it ran succeed or fail together.
    const text = readFileSync(folder + file, 'utf8').replace(/^(begin|commit);[ \t]*$/gim, '');
    await db.query("begin; set local lock_timeout = '15s'");
    await db.query(text);
    await db.query('insert into lune_private.schema_migrations (file) values ($1)', [file]);
    await db.query('commit');
    say(`${file} is in.`);
  }
  await db.end();
} catch (error) {
  await db.query('rollback').catch(() => undefined);
  await db.end().catch(() => undefined);
  stop(`Stopped, nothing half-done was left behind: ${error.message}`);
}
