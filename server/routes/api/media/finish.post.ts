import { head } from '@vercel/blob';
import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { sniffVideo } from '../../../utils/images';
import { rateLimit } from '../../../utils/limits';
import { BLOB_URL, DIRECT_VIDEO_MAX, QUOTA_BLOB, blobEnabled, blobStoreId, deleteBlobs } from '../../../utils/media';

// Step 2 of a large video. Body: { url } (the address Blob returned). Checks that the file is really there, in
// this member's own folder, a real video within the size limit, and then registers it. Returns { id, url } like
// a normal upload.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  if (!(await blobEnabled())) throw new HTTPError('Large videos aren’t available yet.', { status: 503 });
  await rateLimit('upload', me.id);
  const { url } = ((await readBody<{ url?: unknown }>(event)) ?? {}) as { url?: unknown };
  const match = typeof url === 'string' && url.length < 600 ? BLOB_URL.exec(url) : null;
  const store = blobStoreId();
  // Our own store, and a file under the caller's own folder, so nobody can claim someone else's upload.
  if (!match || !store || match[1].toLowerCase() !== store || !decodeURIComponent(match[2]).startsWith(`videos/${me.id}/`)) throw new HTTPError('That upload isn’t yours.', { status: 400 });
  const address = url as string;

  const meta = await head(address).catch(() => null);
  if (!meta) throw new HTTPError('The upload could not be found. Try again.', { status: 404 });
  if (meta.size <= 0 || meta.size > DIRECT_VIDEO_MAX) { await deleteBlobs([address]); throw new HTTPError('Videos can be up to 40 MB.', { status: 413 }); }
  // The first bytes must really be a video, whatever the phone claimed.
  const first = await fetch(address, { headers: { Range: 'bytes=0-31' } }).then(res => res.arrayBuffer()).catch(() => null);
  const type = first ? sniffVideo(new Uint8Array(first)) : null;
  if (!type) { await deleteBlobs([address]); throw new HTTPError('Choose an MP4, WebM or MOV video.', { status: 415 }); }

  const [{ used }] = await sql`select coalesce(sum(size), 0)::bigint as used from public.media where owner_id = ${me.id}`;
  if (Number(used) + meta.size > QUOTA_BLOB) { await deleteBlobs([address]); throw new HTTPError('You have reached your storage limit. Delete some posts with pictures or videos first.', { status: 413 }); }

  const [created] = await sql`
    insert into public.media (owner_id, content_type, blob_url, size) values (${me.id}, ${type}, ${address}, ${meta.size})
    on conflict (blob_url) where blob_url is not null do nothing returning id`;
  if (created) return { id: created.id, url: `/api/media/${created.id}` };
  // Finishing twice gives the same answer; someone else's file is refused.
  const [existing] = await sql`select id, owner_id from public.media where blob_url = ${address}`;
  if (!existing || existing.owner_id !== me.id) throw new HTTPError('That upload isn’t yours.', { status: 403 });
  return { id: existing.id, url: `/api/media/${existing.id}` };
});
