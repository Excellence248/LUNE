import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { DIRECT_VIDEO_MAX, QUOTA_BLOB, blobEnabled } from '../../../utils/media';
import { VIDEO_TYPES } from '../../../utils/images';

// Step 1 of a large video: the app asks for a one-time upload pass, then sends the file straight to Blob
// (it never goes through this server, so Vercel's 4.5 MB request limit doesn't apply). The pass only allows
// a video, up to 40 MB, stored under the member's own folder, for the next 10 minutes. Step 2 is finish.post.ts.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  if (!(await blobEnabled())) throw new HTTPError('Large videos aren’t available yet.', { status: 503 });
  await rateLimit('upload', me.id);
  const body = ((await readBody<HandleUploadBody>(event)) ?? {}) as HandleUploadBody;
  // Only pass requests are accepted here; we confirm uploads ourselves in finish.post.ts.
  if (body.type !== 'blob.generate-client-token') throw new HTTPError('Unsupported request.', { status: 400 });
  return handleUpload({
    request: event.req as Request,
    body,
    onBeforeGenerateToken: async (pathname, clientPayload) => {
      if (!new RegExp(`^videos/${me.id}/[A-Za-z0-9._-]{1,100}$`).test(pathname)) throw new Error('That file name is not allowed.');
      const declared = Number((JSON.parse(clientPayload || '{}') as { size?: unknown }).size);
      if (!Number.isFinite(declared) || declared <= 0 || declared > DIRECT_VIDEO_MAX) throw new Error('Videos can be up to 40 MB.');
      const [{ used }] = await sql`select coalesce(sum(size), 0)::bigint as used from public.media where owner_id = ${me.id}`;
      if (Number(used) + declared > QUOTA_BLOB) throw new Error('You have reached your storage limit. Delete some posts with pictures or videos first.');
      return {
        allowedContentTypes: [...VIDEO_TYPES],
        maximumSizeInBytes: DIRECT_VIDEO_MAX,
        addRandomSuffix: true,
        validUntil: Date.now() + 10 * 60_000,
        cacheControlMaxAge: 31_536_000,
      };
    },
  });
});
