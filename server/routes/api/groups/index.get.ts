import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { groupsReady } from '../../../utils/groups';

// The caller's group chats, most recent first: name, size, the last message and how many are unread.
// ?count=1 answers with just the total unread number, for the badge.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  const me = profile.id;
  const justCount = getQuery(event).count === '1';
  if (!(await groupsReady())) return justCount ? { unread: 0 } : { items: [], unread: 0, available: false };

  const unreadSql = `
    (select count(*)::int from public.group_messages m
      where m.group_id = g.id and m.created_at > gm.last_read_at and m.sender_id <> $1 and m.kind <> 'system' and m.deleted_at is null
        and not public.is_blocked_between($1, m.sender_id))`;

  if (justCount) {
    const [row] = await sql.query(`select coalesce(sum(${unreadSql}), 0)::int as unread from public.group_members gm join public.group_chats g on g.id = gm.group_id where gm.user_id = $1`, [me]);
    return { unread: row.unread as number };
  }

  const items = await sql.query(`
    select g.id, g.name, (select count(*)::int from public.group_members x where x.group_id = g.id) as member_count,
      lm.kind as last_kind, lm.sender_id as last_sender_id, lm.sender_name as last_sender_name, lm.created_at as last_at,
      case when lm.deleted_at is not null then 'This message was deleted'
           when lm.kind = 'voice' then '🎤 Voice message'
           when lm.kind = 'image' then case when lm.content = '' then '📷 Photo' else '📷 ' || lm.content end
           else lm.content end as last_content,
      ${unreadSql} as unread
    from public.group_members gm
    join public.group_chats g on g.id = gm.group_id
    join lateral (
      select m.kind, m.content, m.sender_id, m.created_at, m.deleted_at, coalesce(nullif(sp.display_name, ''), sp.username) as sender_name
      from public.group_messages m join public.profiles sp on sp.id = m.sender_id
      where m.group_id = g.id order by m.created_at desc, m.id desc limit 1
    ) lm on true
    where gm.user_id = $1
    order by g.last_message_at desc
    limit 100`, [me]);
  return { items, unread: items.reduce((total, row) => total + (row.unread as number), 0), available: true };
});
