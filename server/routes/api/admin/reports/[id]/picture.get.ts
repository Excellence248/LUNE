import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { requirePermission } from '../../../../../utils/auth';
import { uuidParam } from '../../../../../utils/admin';
import { sql } from '../../../../../utils/db';

// The picture in a reported chat message, for admins only. Chat pictures are private to the people in the chat;
// this is the one way anyone else sees one, and only for a message somebody reported.
export default defineHandler(async (event) => {
  await requirePermission(event, 'admin.panel');
  const id = uuidParam(getRouterParam(event, 'id'));
  const [row] = await sql`
    select coalesce(mi.content_type, gi.content_type) as content_type, encode(coalesce(mi.bytes, gi.bytes), 'base64') as data
    from public.reports r
    left join public.direct_messages dm on r.target_type = 'message' and dm.id = r.target_id
    left join public.message_images mi on mi.id = dm.image_id
    left join public.group_messages gm on r.target_type = 'group_message' and gm.id = r.target_id
    left join public.group_images gi on gi.id = gm.image_id
    where r.id = ${id} and r.target_type in ('message', 'group_message') and coalesce(mi.id, gi.id) is not null`;
  if (!row) throw new HTTPError('Picture not found', { status: 404 });
  const bytes = Buffer.from(row.data as string, 'base64');
  return new Response(bytes, {
    headers: {
      'Content-Type': row.content_type as string, 'Content-Length': String(bytes.length), 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
});
