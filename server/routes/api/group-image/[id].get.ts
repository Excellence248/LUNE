import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';

// A picture sent in a group. Only people currently in that group can open it, and not once the sender has
// deleted the message.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  const id = uuidParam(getRouterParam(event, 'id'));
  const [row] = await sql`
    select i.content_type, encode(i.bytes, 'base64') as data
    from public.group_images i
    where i.id = ${id}
      and exists (select 1 from public.group_members gm where gm.group_id = i.group_id and gm.user_id = ${profile.id})
      and exists (select 1 from public.group_messages m where m.image_id = i.id and m.deleted_at is null)`;
  if (!row) throw new HTTPError('Picture not found', { status: 404 });
  const bytes = Buffer.from(row.data as string, 'base64');
  return new Response(bytes, {
    headers: {
      'Content-Type': row.content_type as string,
      'Content-Length': String(bytes.length),
      // Private: the address alone is not enough, you must be signed in as a member.
      'Cache-Control': 'private, max-age=31536000, immutable', // ids never change: replays don't re-read the database
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
});
