import { defineHandler } from 'nitro';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { extrasReady } from '../../../utils/extras';

// The caller's starred messages, newest star first, each with the member of that chat.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  if (!(await extrasReady())) return { items: [] };
  const me = profile.id;
  const items = await sql`
    select d.id, d.sender_id, d.created_at, s.created_at as starred_at,
      case when d.kind = 'voice' then '🎤 Voice message' when d.kind = 'image' then '📷 ' || coalesce(nullif(d.content, ''), 'Photo') else d.content end as content,
      o.id as peer_id, o.username, o.display_name, public.avatar_src(o) as avatar_url
    from public.message_stars s
    join public.direct_messages d on d.id = s.message_id
    join public.conversations c on c.id = d.conversation_id
    join public.profiles o on o.id = case when c.member_a = ${me} then c.member_b else c.member_a end
    where s.user_id = ${me} and d.deleted_at is null and not public.is_blocked_between(${me}, o.id)
    order by s.created_at desc limit 200`;
  return { items };
});
