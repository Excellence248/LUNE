import { defineHandler } from 'nitro';
import { getQuery, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { groupMessageSql, groupReactionsReady, membershipOf, requireGroups } from '../../../utils/groups';
import { unlessUnchanged } from '../../../utils/lean';

// A group: its name, its members, and the latest 100 messages (oldest first). Only members can read it.
// Reading marks it read (unreadIds says which messages that was, so the app can show "N new messages");
// ?peek=1 reads without marking. Messages from people you have blocked (or who blocked you) are left out.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  await requireGroups();
  const id = uuidParam(getRouterParam(event, 'id'));
  const peek = getQuery(event).peek === '1';
  const me = profile.id;
  const group = await membershipOf(id, me);
  const messageSql = await groupMessageSql();

  const [members, messages, unread] = await Promise.all([
    sql`
      select p.id, p.username, coalesce(nullif(p.display_name, ''), p.username) as display_name, public.avatar_src(p) as avatar_url, gm.role
      from public.group_members gm join public.profiles p on p.id = gm.user_id
      where gm.group_id = ${id} order by (gm.role = 'admin') desc, gm.joined_at, p.username`,
    sql.query(
      `select * from (select ${messageSql.columns} from public.group_messages m ${messageSql.joins}
        where m.group_id = $1 and (m.kind = 'system' or m.sender_id = $2 or not public.is_blocked_between($2, m.sender_id))
        order by m.created_at desc, m.id desc limit 100) latest order by created_at, id`, [id, me]),
    sql`
      select m.id from public.group_messages m join public.group_members gm on gm.group_id = m.group_id and gm.user_id = ${me}
      where m.group_id = ${id} and m.created_at > gm.last_read_at and m.sender_id <> ${me} and m.kind <> 'system' and m.deleted_at is null`,
  ]);
  // Reactions (once their table exists): who reacted with what, per message.
  const reactionsOn = await groupReactionsReady();
  const reactions = reactionsOn && messages.length
    ? await sql`select message_id, emoji, user_id from public.group_message_reactions where message_id = any(${messages.map(message => message.id as string)}::uuid[]) order by created_at`
    : [];
  const byMessage = new Map<string, { emoji: string; user_id: string }[]>();
  for (const row of reactions) byMessage.set(row.message_id as string, [...(byMessage.get(row.message_id as string) ?? []), { emoji: row.emoji as string, user_id: row.user_id as string }]);
  if (!peek && unread.length) await sql`update public.group_members set last_read_at = now() where group_id = ${id} and user_id = ${me}`;
  return unlessUnchanged(event, {
    group: { id: group.id, name: group.name, my_role: group.role },
    members, messages: reactionsOn ? messages.map(message => ({ ...message, reactions: byMessage.get(message.id as string) ?? [] })) : messages, reactions: reactionsOn, voice: messageSql.voice, unreadIds: unread.map(row => row.id as string),
  });
});
