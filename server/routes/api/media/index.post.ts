import { defineHandler } from 'nitro';
import { HTTPError } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { sniffImage, sniffVideo } from '../../../utils/images';
import { rateLimit } from '../../../utils/limits';
import { QUOTA_BLOB, QUOTA_DATABASE, SERVER_UPLOAD_MAX, blobEnabled, deleteBlobs, purgeOrphanMedia, putMedia } from '../../../utils/media';

// Body: the raw file (a JPG, PNG, WebP or GIF picture, or a short MP4, WebM or MOV video), up to 4 MB.
// Returns { id, url } to use as a post's image_url / video_url. With a Blob store connected the file is kept
// there; otherwise in the database. (Bigger videos go straight to Blob: see direct.post.ts and finish.post.ts.)
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  await rateLimit('upload', me.id);
  const bytes = new Uint8Array(await event.req.arrayBuffer());
  if (!bytes.length || bytes.length > SERVER_UPLOAD_MAX) throw new HTTPError('Choose a picture or video up to 4 MB.', { status: 413 });
  const video = sniffVideo(bytes);
  if (video) {
    // Short clips share the picture store; it needs the video migration to accept them.
    const [ready] = await sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'posts' and column_name = 'video_url') as ok`;
    if (!ready?.ok) throw new HTTPError('Video posts aren’t available yet.', { status: 415 });
  }
  const type = sniffImage(bytes) ?? video;
  if (!type) throw new HTTPError('Choose a JPG, PNG, WebP or GIF picture, or an MP4, WebM or MOV video.', { status: 415 });
  // Uploads that never made it into a post or avatar are deleted after a day.
  if (Math.random() < 0.05) await purgeOrphanMedia().catch(() => undefined);

  const useBlob = await blobEnabled();
  const [{ used }] = await sql`select coalesce(sum(size), 0)::bigint as used from public.media where owner_id = ${me.id}`;
  if (Number(used) + bytes.length > (useBlob ? QUOTA_BLOB : QUOTA_DATABASE)) throw new HTTPError('You have reached your storage limit. Delete some posts with pictures or videos first.', { status: 413 });

  // Blob first; if it is unreachable the upload still succeeds, in the database.
  let blobUrl: string | null = null;
  if (useBlob) {
    try { blobUrl = await putMedia(crypto.randomUUID(), type, bytes); } catch { blobUrl = null; }
  }
  try {
    const [row] = blobUrl
      ? await sql`insert into public.media (owner_id, content_type, blob_url, size) values (${me.id}, ${type}, ${blobUrl}, ${bytes.length}) returning id`
      : await sql`insert into public.media (owner_id, content_type, bytes) values (${me.id}, ${type}, ${'\\x' + Buffer.from(bytes).toString('hex')}::bytea) returning id`;
    return { id: row.id, url: `/api/media/${row.id}` };
  } catch (error) {
    if (blobUrl) await deleteBlobs([blobUrl]);
    throw error;
  }
});
