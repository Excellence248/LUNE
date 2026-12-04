import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requirePermission } from '../../../../utils/auth';
import { requireCanView } from '../../../../utils/subscriptions';
import { isUuid } from '../../../../utils/calls';
import { rateLimit } from '../../../../utils/limits';
import { enforceCivility } from '../../../../utils/moderation';
import { sql } from '../../../../utils/db';
import { nameOf, notifyMentions, notifyPostOwner, pushTo } from '../../../../utils/push';
import { replyThreadsReady } from '../../../../utils/replies';

const MEDIA_PATH = /^\/api\/media\/([0-9a-f-]{36})$/;

// Body: { content, parent_id?, image_url? }. image_url is one picture the caller uploaded to /api/media.
// parent_id answers another reply on the same post (like Twitter).
// Returns the new reply with its author.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'reply.create');
  await rateLimit('reply', me.id);
  const post = uuidParam(getRouterParam(event, 'id'));
  await requireCanView(post, me.id);
  type Body = { content?: unknown; parent_id?: unknown; image_url?: unknown };
  const { content, parent_id, image_url } = ((await readBody<Body>(event)) ?? {}) as Body;
  const text = typeof content === 'string' ? content.trim() : '';
  const picture = image_url == null || image_url === '' ? null : typeof image_url === 'string' ? MEDIA_PATH.exec(image_url) : undefined;
  if (picture === undefined) throw new HTTPError('Upload your picture again, then retry.', { status: 400 });
  if (text.length > 1000 || (!text && !picture)) throw new HTTPError('Replies must contain 1–1,000 characters or a picture.', { status: 400 });
  if (picture) {
    const [ready] = await sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'replies' and column_name = 'image_url') as ok`;
    if (!ready?.ok) throw new HTTPError('Pictures in replies aren’t available yet.', { status: 503 });
    const [mine] = await sql`select 1 from public.media where id = ${picture[1]} and owner_id = ${me.id} and content_type like 'image/%'`;
    if (!mine) throw new HTTPError('Upload your picture again, then retry.', { status: 400 });
  }
  const imageUrl = picture ? picture[0] : null;
  if (parent_id != null && !isUuid(parent_id)) throw new HTTPError('Invalid reply.', { status: 400 });
  const parent = (parent_id as string | null | undefined) ?? null;
  if (parent && !(await replyThreadsReady())) throw new HTTPError('Replying to replies isn’t available yet.', { status: 503 });
  if (text) await enforceCivility(me.id, 'reply', text);
  try {
    const [row] = imageUrl
      ? await sql`
          insert into public.replies (post_id, user_id, content, parent_id, image_url) values (${post}, ${me.id}, ${text}, ${parent}, ${imageUrl})
          returning public.reply_json(replies.*) as reply`
      : parent
      ? await sql`
          insert into public.replies (post_id, user_id, content, parent_id) values (${post}, ${me.id}, ${text}, ${parent})
          returning public.reply_json(replies.*) as reply`
      : await sql`
          insert into public.replies (post_id, user_id, content) values (${post}, ${me.id}, ${text})
          returning public.reply_json(replies.*) as reply`;
    const summary = text || 'Sent a picture';
    await notifyPostOwner(me.id, post, 'reply', summary);
    if (parent) {
      // The person you answered hears about it too (unless it is you, or they also own the post and were just told).
      const [answered] = await sql`
        select r.user_id, (po.user_id = r.user_id) as owns_post from public.replies r join public.posts po on po.id = r.post_id where r.id = ${parent}`;
      if (answered && answered.user_id !== me.id && !answered.owns_post) {
        const { name } = await nameOf(me.id);
        await pushTo(answered.user_id as string, { title: `${name} replied to you`, body: summary, url: `/post/${post}`, tag: `reply:${parent}`, category: 'replies' });
      }
    }
    if (text) await notifyMentions(me.id, text, `/post/${post}`);
    return row.reply;
  } catch (error) {
    const code = (error as { code?: string }).code;
    // Raised by the database when either member has blocked the other.
    if (code === '42501') throw new HTTPError((error as Error).message, { status: 403 });
    if (code === '23503') throw new HTTPError('This post or reply no longer exists.', { status: 404 });
    if (code === '23514') throw new HTTPError((error as Error).message, { status: 400 });
    throw error;
  }
});
