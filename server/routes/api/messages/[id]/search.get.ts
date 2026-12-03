import { defineHandler } from 'nitro';
import { HTTPError, getQuery, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { conversationWith } from '../../../../utils/messages';

// ?q= (2–100 characters): the newest 50 messages in your chat with member :id whose text contains it.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  await rateLimit('chatAction', profile.id);
  const peer = uuidParam(getRouterParam(event, 'id'));
  const q = String(getQuery(event).q ?? '').trim();
  if (q.length < 2 || q.length > 100) throw new HTTPError('Search for 2 to 100 characters.', { status: 400 });
  const conversation = await conversationWith(profile.id, peer);
  if (!conversation) return { items: [] };
  const items = await sql`
    select d.id, d.sender_id, d.content, d.created_at from public.direct_messages d
    where d.conversation_id = ${conversation} and d.deleted_at is null and strpos(lower(d.content), lower(${q})) > 0
    order by d.created_at desc limit 50`;
  return { items };
});
