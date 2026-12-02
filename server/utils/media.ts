import { del, put } from '@vercel/blob';
import { sql } from './db';

/*
 * Where uploads are kept. With a Vercel Blob store connected (BLOB_READ_WRITE_TOKEN is set), new pictures and
 * videos go there and are served from the CDN; without one they stay in the database, as before. The public
 * address /api/media/<id> is the same either way.
 */
export const MB = 1024 * 1024;
/** Request bodies through our server stop at Vercel's 4.5 MB limit. */
export const SERVER_UPLOAD_MAX = 4 * MB;
/** Videos sent straight from the phone to Blob can be larger. */
export const DIRECT_VIDEO_MAX = 40 * MB;
export const QUOTA_DATABASE = 100 * MB;
export const QUOTA_BLOB = 500 * MB;

export const blobConfigured = () => !!process.env.BLOB_READ_WRITE_TOKEN;

/** "vercel_blob_rw_<storeId>_<secret>" → the store id, which is also the start of every blob address. */
export const blobStoreId = () => /^vercel_blob_rw_([a-zA-Z0-9]+)_/.exec(process.env.BLOB_READ_WRITE_TOKEN ?? '')?.[1]?.toLowerCase() ?? null;

export const BLOB_URL = /^https:\/\/([a-zA-Z0-9-]+)\.public\.blob\.vercel-storage\.com\/(.+)$/;

let readyUntil = 0;
let readyValue = false;
/** True once migration 20261201_media_storage.sql is applied (cached for a minute, so deploys before it still work). */
export const mediaStorageReady = async () => {
  if (Date.now() < readyUntil) return readyValue;
  const [row] = await sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'media' and column_name = 'blob_url') as ok`;
  readyValue = !!row?.ok;
  readyUntil = Date.now() + (readyValue ? 3600_000 : 60_000);
  return readyValue;
};

/** Blob is both connected and ready in the database. */
export const blobEnabled = async () => blobConfigured() && (await mediaStorageReady());

/** Stores a file in Blob and returns its public address. */
export const putMedia = async (id: string, type: string, bytes: Uint8Array) => {
  const result = await put(`media/${id}`, Buffer.from(bytes), { access: 'public', contentType: type, addRandomSuffix: true, cacheControlMaxAge: 31_536_000 });
  return result.url;
};

/** Deletes blobs, best effort: a failure only leaves a file behind that nobody can reach. */
export const deleteBlobs = async (urls: string[]) => {
  if (!blobConfigured()) return;
  for (let at = 0; at < urls.length; at += 100) await del(urls.slice(at, at + 100)).catch(() => undefined);
};

/** Removes uploads nobody uses after a day, together with their blobs. Returns how many went. */
export const purgeOrphanMedia = async (): Promise<number> => {
  if (!(await mediaStorageReady())) {
    const [row] = await sql`select public.delete_orphan_media() as n`;
    return Number(row?.n ?? 0);
  }
  const rows = (await sql`select id, blob_url from public.orphan_media()`) as { id: string; blob_url: string | null }[];
  if (!rows.length) return 0;
  await deleteBlobs(rows.flatMap(row => (row.blob_url ? [row.blob_url] : [])));
  await sql`delete from public.media where id = any(${rows.map(row => row.id)}::uuid[])`;
  return rows.length;
};
