import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requirePermission } from '../../../../utils/auth';
import { isUuid } from '../../../../utils/calls';
import { sql } from '../../../../utils/db';
import { groupError, loadGroupMessage, membershipOf, notifyGroup, requireGroups } from '../../../../utils/groups';
import { sniffImage } from '../../../../utils/images';
import { rateLimit } from '../../../../utils/limits';
import { enforceCivility } from '../../../../utils/moderation';

// Vercel caps request bodies at 4.5 MB, so pictures stop at 4 MB.
const MAX_BYTES = 4 * 1024 * 1024;

// Body: the raw picture (JPG, PNG, WebP or GIF, up to 4 MB). Headers: X-Caption (optional, URL-encoded) and
// X-Reply-To (optional, a message in this group). Sends it as a picture message; only members can open it.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await requireGroups();
  await rateLimit('chatImage', me.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const group = await membershipOf(id, me.id);
  const bytes = new Uint8Array(await event.req.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) throw new HTTPError('Choose a picture up to 4 MB.', { status: 413 });
  const type = sniffImage(bytes);
  if (!type) throw new HTTPError('Choose a JPG, PNG, WebP, or GIF picture.', { status: 415 });
  let caption = '';
  try { caption = decodeURIComponent(event.req.headers.get('x-caption') ?? '').trim(); } catch { throw new HTTPError('Invalid caption.', { status: 400 }); }
  if (caption.length > 2000) throw new HTTPError('Captions must be 2,000 characters or fewer.', { status: 400 });
  const replyHeader = event.req.headers.get('x-reply-to');
  if (replyHeader && !isUuid(replyHeader)) throw new HTTPError('Invalid reply.', { status: 400 });
  if (caption) await enforceCivility(me.id, 'message', caption);
  if (replyHeader) {
    const [found] = await sql`select 1 from public.group_messages where id = ${replyHeader} and group_id = ${id}`;
    if (!found) throw new HTTPError('The message you are replying to no longer exists.', { status: 404 });
  }
  const hex = '\\x' + Buffer.from(bytes).toString('hex');
  try {
    const [sent] = await sql`
      with pic as (
        insert into public.group_images (group_id, sender_id, content_type, bytes) values (${id}, ${me.id}, ${type}, ${hex}::bytea) returning id
      ), ins as (
        insert into public.group_messages (group_id, sender_id, kind, content, image_id, reply_to_id)
        select ${id}, ${me.id}, 'image', ${caption}, pic.id, ${replyHeader || null} from pic returning id, created_at
      ), bump as (
        update public.group_chats set last_message_at = (select created_at from ins) where id = ${id} returning id
      )
      select id from ins`;
    await notifyGroup(me.id, id, group.name, caption ? `📷 ${caption}` : '📷 Photo');
    return await loadGroupMessage(sent.id as string);
  } catch (error) { return groupError(error); }
});
