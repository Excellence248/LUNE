import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { deleteBlobs } from '../../../utils/media';
import { requireNews } from '../../../utils/ready';

// Deletes the caller's own recording for good. (Admins use /api/admin/recordings/:id/remove.)
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await requireNews();
  await rateLimit('delete', profile.id);
  const [row] = await sql`delete from public.space_recordings where id = ${uuidParam(getRouterParam(event, 'id'))} and host_id = ${profile.id} returning blob_url`;
  if (!row) throw new HTTPError('This recording is no longer available.', { status: 404 });
  if (row.blob_url) await deleteBlobs([row.blob_url as string]);
  return { ok: true };
});
