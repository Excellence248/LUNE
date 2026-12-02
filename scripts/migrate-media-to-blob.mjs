// Moves uploads that are still stored inside the database to Vercel Blob, one by one, and frees their space
// in the database. Safe to stop and run again: each upload is moved, then its row is switched over.
//
//   node --env-file=.env.local scripts/migrate-media-to-blob.mjs          shows what it WOULD move
//   node --env-file=.env.local scripts/migrate-media-to-blob.mjs --go     moves them
//
// Needs DATABASE_URL and BLOB_READ_WRITE_TOKEN (after `vercel env pull .env.local`), and the migration
// 20261201_media_storage.sql applied. Pictures keep the same /api/media/<id> address, so nothing else changes.
import { put } from '@vercel/blob';
import pg from 'pg';

const go = process.argv.includes('--go');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set. Connect a Blob store in Vercel, then run `vercel env pull .env.local`.');

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const [{ ok }] = (await db.query("select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'media' and column_name = 'blob_url') as ok")).rows;
  if (!ok) throw new Error('Apply neon/migrations/20261201_media_storage.sql first.');

  const { rows } = await db.query('select id, content_type, size from public.media where bytes is not null and blob_url is null order by created_at');
  const total = rows.reduce((sum, row) => sum + Number(row.size ?? 0), 0);
  console.log(`${rows.length} uploads (${(total / 1048576).toFixed(1)} MB) are stored in the database.`);
  if (!go) { console.log('Nothing was changed. Run again with --go to move them.'); process.exit(0); }

  let moved = 0;
  for (const row of rows) {
    const { rows: [file] } = await db.query('select bytes from public.media where id = $1 and blob_url is null', [row.id]);
    if (!file?.bytes) continue;
    const blob = await put(`media/${row.id}`, file.bytes, { access: 'public', contentType: row.content_type, addRandomSuffix: true, cacheControlMaxAge: 31_536_000 });
    // Only switch the row over once the file is safely in Blob.
    await db.query('update public.media set blob_url = $2, bytes = null where id = $1 and blob_url is null', [row.id, blob.url]);
    moved++;
    if (moved % 10 === 0) console.log(`  moved ${moved}/${rows.length}`);
  }
  console.log(`Done: ${moved} uploads moved to Blob. The database space is reclaimed automatically over the next while.`);
} finally {
  await db.end();
}
