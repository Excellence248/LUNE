import { HTTPError } from 'nitro/h3';
import { sql } from './db';
import { nameOf, pushTo } from './push';

/** True once migration 20261202_group_chats.sql is applied (looked up at most once a minute). */
let cached: { at: number; ready: boolean } | null = null;
export const groupsReady = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 60_000)) return cached.ready;
  const [row] = await sql`select to_regclass('public.group_chats') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

/** True once migration 20261209_group_reactions.sql is applied. */
let reactionsCached: { at: number; ready: boolean } | null = null;
export const groupReactionsReady = async () => {
  if (reactionsCached && Date.now() - reactionsCached.at < (reactionsCached.ready ? 3600_000 : 60_000)) return reactionsCached.ready;
  const [row] = await sql`select to_regclass('public.group_message_reactions') is not null as ready`;
  reactionsCached = { at: Date.now(), ready: !!row?.ready };
  return reactionsCached.ready;
};

export const requireGroups = async () => {
  if (!(await groupsReady())) throw new HTTPError('Group chats aren’t available yet. Please try again soon.', { status: 503 });
};

/** Turns an error the database raised on purpose into a readable answer. */
export const groupError = (error: unknown): never => {
  if (error instanceof HTTPError) throw error;
  const code = (error as { code?: string }).code;
  const message = (error as Error).message;
  if (code === '42501') throw new HTTPError(message, { status: 403 });
  if (code === '23514') throw new HTTPError(message, { status: 400 });
  if (code === 'P0002') throw new HTTPError(message, { status: 404 });
  throw error;
};

/** A message as the app shows it: who sent it, the quote it answers, and its picture. Deleted ones are blanked. */
export const GROUP_MESSAGE_COLUMNS = `
  m.id, m.sender_id, m.kind, m.created_at,
  case when m.deleted_at is null then m.content else '' end as content,
  (m.deleted_at is not null) as deleted,
  case when m.deleted_at is null then m.image_id end as image_id,
  m.reply_to_id, rp.sender_id as reply_sender_id,
  case when rp.deleted_at is null then left(rp.content, 160) else '' end as reply_content,
  coalesce(rp.kind = 'image' and rp.deleted_at is null, false) as reply_image,
  coalesce(rp.deleted_at is not null, false) as reply_deleted,
  sp.username as sender_username, coalesce(nullif(sp.display_name, ''), sp.username) as sender_name, public.avatar_src(sp) as sender_avatar`;
export const GROUP_MESSAGE_JOINS = `
  join public.profiles sp on sp.id = m.sender_id
  left join public.group_messages rp on rp.id = m.reply_to_id`;

/** True once migration 20261210_group_voice.sql is applied. */
let voiceCached: { at: number; ready: boolean } | null = null;
export const groupVoiceReady = async () => {
  if (voiceCached && Date.now() - voiceCached.at < (voiceCached.ready ? 3600_000 : 60_000)) return voiceCached.ready;
  const [row] = await sql`select to_regclass('public.group_voice_notes') is not null as ready`;
  voiceCached = { at: Date.now(), ready: !!row?.ready };
  return voiceCached.ready;
};

/** The message columns and joins, with the voice-note details once voice notes exist. */
export const groupMessageSql = async () => {
  const voice = await groupVoiceReady();
  return {
    voice,
    columns: voice
      ? `${GROUP_MESSAGE_COLUMNS},
  case when m.deleted_at is null then m.voice_id end as voice_id, gv.duration_ms, gv.peaks,
  coalesce(rp.kind = 'voice' and rp.deleted_at is null, false) as reply_voice`
      : GROUP_MESSAGE_COLUMNS,
    joins: voice ? `${GROUP_MESSAGE_JOINS}
  left join public.group_voice_notes gv on gv.id = m.voice_id and m.deleted_at is null` : GROUP_MESSAGE_JOINS,
  };
};

export const loadGroupMessage = async (id: string) => {
  const { columns, joins } = await groupMessageSql();
  const rows = await sql.query(`select ${columns} from public.group_messages m ${joins} where m.id = $1`, [id]);
  return rows[0];
};

/** Confirms the caller is in the group and returns the group's name; 404 otherwise (so groups can't be probed). */
export const membershipOf = async (groupId: string, userId: string) => {
  const [row] = await sql`
    select g.id, g.name, gm.role from public.group_chats g
    join public.group_members gm on gm.group_id = g.id and gm.user_id = ${userId}
    where g.id = ${groupId}`;
  if (!row) throw new HTTPError('Group not found', { status: 404 });
  return row as { id: string; name: string; role: 'admin' | 'member' };
};

/** Tells every other member about a new message (people who have blocked the sender are skipped). */
export const notifyGroup = async (senderId: string, groupId: string, groupName: string, preview: string) => {
  try {
    const [people, sender] = await Promise.all([
      sql`select gm.user_id from public.group_members gm
          where gm.group_id = ${groupId} and gm.user_id <> ${senderId} and not public.is_blocked_between(gm.user_id, ${senderId})`,
      nameOf(senderId),
    ]);
    await Promise.allSettled(people.map(person => pushTo(person.user_id as string, {
      title: groupName, body: `${sender.name}: ${preview}`, url: `/messages/g/${groupId}`, tag: `grp:${groupId}`, category: 'messages',
    })));
  } catch { /* a failed notification never blocks the message */ }
};

/** Unread messages across all of a member's groups (0 before the migration is applied). */
export const groupUnread = async (userId: string): Promise<number> => {
  if (!(await groupsReady())) return 0;
  const [row] = await sql`
    select count(*)::int as unread
    from public.group_members gm
    join public.group_messages m on m.group_id = gm.group_id
    where gm.user_id = ${userId} and m.created_at > gm.last_read_at and m.sender_id <> ${userId}
      and m.kind <> 'system' and m.deleted_at is null and not public.is_blocked_between(${userId}, m.sender_id)`;
  return (row?.unread as number) ?? 0;
};
