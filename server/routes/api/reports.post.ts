import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../utils/auth';
import { sql } from '../../utils/db';
import { rateLimit } from '../../utils/limits';
import { articlesReady } from '../../utils/articles';
import { reportsExtended } from '../../utils/reports';

const REASONS = ['spam', 'harassment', 'hate', 'violence', 'sexual', 'scam', 'impersonation', 'other'];
const PLAIN = ['post', 'reply', 'profile'];
const EXTRA = ['story', 'message', 'group_message', 'article'];
interface Body { target_type?: unknown; target_id?: unknown; reason?: unknown; details?: unknown }
interface Found { owner: string; snapshot?: string; picture?: boolean; media?: string | null }

// Body: { target_type: 'post' | 'reply' | 'profile' | 'story' | 'message' | 'group_message' | 'article', target_id, reason, details? }.
// Admins see it in the panel. You can only report a story you can see, and a message in a conversation or group
// you are in. A story, message or article report keeps a copy of what was reported, because stories expire and the
// others can be deleted or changed. Admins only ever see that one item, never the rest of the conversation.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'report.create');
  await rateLimit('report', me.id);
  const body = ((await readBody<Body>(event)) ?? {}) as Body;
  const type = typeof body.target_type === 'string' ? body.target_type : '';
  const id = typeof body.target_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.target_id) ? body.target_id : null;
  const details = typeof body.details === 'string' ? body.details.trim() : '';
  if (![...PLAIN, ...EXTRA].includes(type) || !id) throw new HTTPError('Choose something to report.', { status: 400 });
  if (typeof body.reason !== 'string' || !REASONS.includes(body.reason)) throw new HTTPError('Choose a reason.', { status: 400 });
  if (details.length > 1000) throw new HTTPError('Keep the details under 1,000 characters.', { status: 400 });
  const extra = EXTRA.includes(type);
  if (extra && !(await reportsExtended())) throw new HTTPError('Reporting this isn’t available yet. Please try again soon.', { status: 503 });

  if (type === 'article' && !(await articlesReady())) throw new HTTPError('Reporting this isn’t available yet. Please try again soon.', { status: 503 });

  let found: Found | undefined;
  if (type === 'post') {
    const [row] = await sql`select user_id as owner from public.posts where id = ${id}`;
    found = row as Found | undefined;
  } else if (type === 'reply') {
    const [row] = await sql`select user_id as owner from public.replies where id = ${id}`;
    found = row as Found | undefined;
  } else if (type === 'profile') {
    const [row] = await sql`select id as owner from public.profiles where id = ${id}`;
    found = row as Found | undefined;
  } else if (type === 'story') {
    const [row] = await sql`
      select s.user_id as owner, s.content as snapshot, s.media_url as media from public.stories s
      where s.id = ${id} and s.expires_at > now()
        and exists (select 1 from public.follows f where f.follower_id = ${me.id} and f.following_id = s.user_id)`;
    found = row as Found | undefined;
  } else if (type === 'article') {
    const [row] = await sql`
      select a.user_id as owner, a.title || E'\n\n' || a.body as snapshot, a.cover_url as media from public.articles a
      where a.id = ${id} and a.published_at is not null and a.removed_at is null`;
    found = row as Found | undefined;
  } else if (type === 'message') {
    const [row] = await sql`
      select d.sender_id as owner, d.content as snapshot, (d.image_id is not null) as picture
      from public.direct_messages d join public.conversations c on c.id = d.conversation_id
      where d.id = ${id} and d.deleted_at is null and (c.member_a = ${me.id} or c.member_b = ${me.id})`;
    found = row as Found | undefined;
  } else {
    const [row] = await sql`
      select m.sender_id as owner, case when m.kind = 'voice' then '🎤 Voice message (the audio isn’t kept in the report)' else m.content end as snapshot, (m.image_id is not null) as picture
      from public.group_messages m join public.group_members gm on gm.group_id = m.group_id and gm.user_id = ${me.id}
      where m.id = ${id} and m.kind <> 'system' and m.deleted_at is null`;
    found = row as Found | undefined;
  }
  // The same answer whether it is gone or you are not allowed to see it, so this can't be used to probe.
  if (!found) throw new HTTPError('That no longer exists.', { status: 404 });
  if (found.owner === me.id) throw new HTTPError('You can’t report yourself.', { status: 400 });
  try {
    if (extra) {
      await sql`
        insert into public.reports (reporter_id, target_type, target_id, target_profile_id, reason, details, snapshot, snapshot_picture, snapshot_media)
        values (${me.id}, ${type}, ${id}, ${found.owner}, ${body.reason}, ${details}, ${(found.snapshot ?? '').slice(0, 2000)}, ${!!found.picture}, ${found.media ?? null})`;
    } else {
      await sql`
        insert into public.reports (reporter_id, target_type, target_id, target_profile_id, reason, details)
        values (${me.id}, ${type}, ${id}, ${found.owner}, ${body.reason}, ${details})`;
    }
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new HTTPError('You already reported this. The admins will review it.', { status: 409 });
    throw error;
  }
  return { ok: true };
});
