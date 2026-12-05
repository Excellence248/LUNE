import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { groupUnread, groupsReady } from '../../../utils/groups';
import { rateLimit } from '../../../utils/limits';

// For the Lune Android app's own notifier: phones without Google services (Huawei) can't receive push, so
// the app asks every few seconds what arrived since ?since= (an ISO time from the last answer's `now`;
// default: the last 2 minutes). Answer:
//   unread  every unread chat message (direct and group) and activity item, for the number on the app icon
//   items   the new ones since `since` (up to 40, oldest first), each with a title, body, url and tag
//   call    a call ringing for you right now, if any
// Muted chats and notification types you switched off are left out of items, but still count in unread.
// Nothing here marks anything read.

interface Item { id: string; kind: 'message' | 'group' | 'activity'; title: string; body: string; url: string; tag: string; at: string }

const preview = (kind: string, content: string) =>
  kind === 'voice' ? '🎤 Voice message' : kind === 'image' ? (content ? `📷 ${content}` : '📷 Photo') : content;

const ACTIVITY: Record<string, { pref: string; verb: string }> = {
  like: { pref: 'likes', verb: 'liked your post' },
  repost: { pref: 'likes', verb: 'reposted your post' },
  reply: { pref: 'replies', verb: 'replied to your post' },
  follow: { pref: 'follows', verb: 'followed you' },
  mention: { pref: 'mentions', verb: 'mentioned you' },
};

export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  const me = profile.id;
  await rateLimit('inbox', me);
  const raw = String(getQuery(event).since ?? '');
  const parsed = raw ? new Date(raw) : null;
  const since = parsed && !Number.isNaN(parsed.getTime()) && Date.now() - parsed.getTime() < 86_400_000 ? parsed : new Date(Date.now() - 120_000);
  const now = new Date().toISOString();

  // A member who never opened the switches has no row: everything is on.
  const [prefs] = await sql`select messages, calls, replies, likes, follows, mentions from public.notification_prefs where user_id = ${me}`.catch(() => []);
  const on = (key: string) => !prefs || prefs[key] !== false;

  await sql`select public.sweep_calls()`.catch(() => undefined);
  const groups = await groupsReady();
  const [[dmCount], dms, [activityCount], activity, [ringing], groupCount, groupItems] = await Promise.all([
    sql`
      select count(*)::int as n from public.direct_messages d join public.conversations c on c.id = d.conversation_id
      where (c.member_a = ${me} or c.member_b = ${me}) and d.sender_id <> ${me} and d.read_at is null and d.deleted_at is null
        and not public.is_blocked_between(c.member_a, c.member_b)`,
    sql`
      select d.id, d.created_at, d.kind, d.content, s.username, coalesce(nullif(s.display_name, ''), s.username) as name
      from public.direct_messages d
      join public.conversations c on c.id = d.conversation_id
      join public.profiles s on s.id = d.sender_id
      where (c.member_a = ${me} or c.member_b = ${me}) and d.sender_id <> ${me} and d.read_at is null and d.deleted_at is null
        and d.created_at > ${since.toISOString()} and not public.is_blocked_between(c.member_a, c.member_b)
        and not exists (select 1 from public.chat_settings cs where cs.user_id = ${me} and cs.peer_id = d.sender_id and cs.muted_until > now())
      order by d.created_at limit 40`,
    sql`select count(*)::int as n from public.notifications where user_id = ${me} and read = false`,
    sql`
      select n.id, n.type, n.post_id, n.created_at, a.username, coalesce(nullif(a.display_name, ''), a.username) as name
      from public.notifications n join public.profiles a on a.id = n.actor_id
      where n.user_id = ${me} and n.read = false and n.created_at > ${since.toISOString()}
      order by n.created_at limit 40`,
    sql`
      select c.id, c.kind, p.username, coalesce(nullif(p.display_name, ''), p.username) as name
      from public.calls c join public.profiles p on p.id = c.caller_id
      where c.callee_id = ${me} and c.status = 'ringing' order by c.created_at desc limit 1`,
    groupUnread(me),
    groups
      ? sql`
          select m.id, m.created_at, m.kind, m.content, g.id as group_id, g.name as group_name, coalesce(nullif(s.display_name, ''), s.username) as name
          from public.group_members gm
          join public.group_messages m on m.group_id = gm.group_id
          join public.group_chats g on g.id = gm.group_id
          join public.profiles s on s.id = m.sender_id
          where gm.user_id = ${me} and m.sender_id <> ${me} and m.kind <> 'system' and m.deleted_at is null
            and m.created_at > gm.last_read_at and m.created_at > ${since.toISOString()} and not public.is_blocked_between(${me}, m.sender_id)
          order by m.created_at limit 40`
      : Promise.resolve([]),
  ]);

  const at = (value: unknown) => new Date(value as string).toISOString();
  const items: Item[] = [];
  if (on('messages')) {
    for (const m of dms) {
      items.push({ id: m.id as string, kind: 'message', title: m.name as string, body: preview(m.kind as string, m.content as string), url: `/messages/${encodeURIComponent(m.username as string)}`, tag: `dm:${m.username}`, at: at(m.created_at) });
    }
    for (const m of groupItems) {
      items.push({ id: m.id as string, kind: 'group', title: m.group_name as string, body: `${m.name}: ${preview(m.kind as string, m.content as string)}`, url: `/messages/g/${m.group_id}`, tag: `group:${m.group_id}`, at: at(m.created_at) });
    }
  }
  for (const n of activity) {
    const kind = ACTIVITY[n.type as string];
    if (kind && !on(kind.pref)) continue;
    items.push({
      id: n.id as string, kind: 'activity', title: 'Lune',
      body: `${n.name} ${kind?.verb ?? String(n.type).replace(/_/g, ' ')}`,
      url: n.post_id ? `/post/${n.post_id}` : `/profile/${encodeURIComponent(n.username as string)}`,
      tag: `activity:${n.type}:${n.post_id ?? n.username}`, at: at(n.created_at),
    });
  }
  items.sort((a, b) => a.at.localeCompare(b.at));

  return {
    now,
    unread: ((dmCount?.n as number) ?? 0) + (groupCount as number) + ((activityCount?.n as number) ?? 0),
    items: items.slice(-40),
    call: ringing && on('calls')
      ? { id: ringing.id as string, kind: ringing.kind as string, name: ringing.name as string, url: `/messages/${encodeURIComponent(ringing.username as string)}` }
      : null,
  };
});
