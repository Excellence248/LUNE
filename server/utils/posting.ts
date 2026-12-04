import { HTTPError } from 'nitro/h3';
import { sql } from './db';
import { extrasReady, requireExtras } from './extras';
import { feedFeatures } from './feed';
import { enforceCivility } from './moderation';
import { notifyBell } from './bells';
import { notifyMentions } from './push';
import { refuseIfSubscribersOnly, subscriptionsReady } from './subscriptions';

const MEDIA_PATH = /^\/api\/media\/([0-9a-f-]{36})$/;
const MAX_PARTS = 10;
const MAX_PICTURES = 10;

interface PartInput { content?: unknown; images?: unknown; video?: unknown }
export interface PostBody { subscribers_only?: unknown; video?: unknown; content?: unknown; image_url?: unknown; images?: unknown; parts?: unknown; community?: unknown; quote_of?: unknown; poll?: unknown; publish_at?: unknown }
const POLL_HOURS = [1, 6, 24, 72, 168];

type Part = { content: string; images: string[]; video?: string };
interface CheckedPost { subscribersOnly: boolean; parts: Part[]; video: string | null; community: string | null; quoteOf: string | null; poll: { options: string[]; hours: number } | null; threads: boolean }

// Checks a post, or a whole thread, with up to 10 pictures each, without saving anything.
//   { parts: [{ content, images: ['/api/media/<id>', …] }, …], community?: slug }
//     parts[0] is the post and the rest are its follow-ups (a thread of up to 10 posts).
//   { content, image_url? }   the original single-post form, still accepted.
// Pictures must be ones the caller uploaded to /api/media. Every part is checked by the hate-speech filter.
//   quote_of: the ID of a post this one quotes (its preview shows inside the new post).
//   video: '/api/media/<id>' (or parts[0].video): one short clip on the first post, instead of pictures.
//   poll: { options: [2–4 texts of 1–80 characters], hours: 1 | 6 | 24 | 72 | 168 } on the first post.
const checkPost = async (me: { id: string }, body: PostBody): Promise<CheckedPost> => {
  // Both forms become a list of parts.
  const inputs: PartInput[] = Array.isArray(body.parts)
    ? (body.parts as PartInput[])
    : [{ content: body.content, images: Array.isArray(body.images) ? body.images : typeof body.image_url === 'string' && body.image_url ? [body.image_url] : [] }];
  if (!inputs.length || inputs.length > MAX_PARTS) throw new HTTPError(`A thread has 1 to ${MAX_PARTS} posts.`, { status: 400 });

  // One video on the first post (needs the reply-pictures/video migration).
  const rawVideo = body.video ?? inputs[0]?.video;
  if (rawVideo != null && (typeof rawVideo !== 'string' || !MEDIA_PATH.test(rawVideo))) throw new HTTPError('Upload your video again, then retry.', { status: 400 });
  const video = (rawVideo as string | undefined) ?? null;

  const parts = inputs.map((input, index) => {
    const content = typeof input?.content === 'string' ? input.content.trim() : '';
    const raw = Array.isArray(input?.images) ? input.images : [];
    if (raw.some(picture => typeof picture !== 'string' || !MEDIA_PATH.test(picture))) throw new HTTPError('Upload your pictures again, then retry.', { status: 400 });
    const images = [...new Set(raw as string[])];
    const label = inputs.length > 1 ? ` (post ${index + 1})` : '';
    if (content.length > 2000) throw new HTTPError(`Posts must be 2,000 characters or fewer${label}.`, { status: 400 });
    if (images.length > MAX_PICTURES) throw new HTTPError(`A post can have up to ${MAX_PICTURES} pictures${label}.`, { status: 400 });
    if (video && index === 0 && images.length) throw new HTTPError('A post can have pictures or a video, not both.', { status: 400 });
    if (!content && !images.length && !(video && index === 0)) throw new HTTPError(`Write something or attach a picture${label}.`, { status: 400 });
    return index === 0 && video ? { content, images, video } : { content, images };
  });

  const features = await feedFeatures();
  if (parts.length > 1 && !features.threads) throw new HTTPError('Threads aren’t available yet.', { status: 400 });
  if (!features.images && parts.some(part => part.images.length > 1)) throw new HTTPError('Posting several pictures isn’t available yet.', { status: 400 });
  if (body.community != null && !features.communities) throw new HTTPError('Communities aren’t available yet.', { status: 400 });

  for (const part of parts) if (part.content) await enforceCivility(me.id, 'post', part.content);

  // Every picture must be the caller's own upload.
  const ids = [...new Set(parts.flatMap(part => part.images.map(picture => MEDIA_PATH.exec(picture)![1])))];
  if (ids.length) {
    const owned = await sql`select id from public.media where id = any(${ids}::uuid[]) and owner_id = ${me.id}`;
    if (owned.length !== ids.length) throw new HTTPError('Upload your pictures again, then retry.', { status: 400 });
  }

  if (video) {
    const [ready] = await sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'posts' and column_name = 'video_url') as ok`;
    if (!ready?.ok) throw new HTTPError('Video posts aren’t available yet.', { status: 503 });
    const [mine] = await sql`select 1 from public.media where id = ${MEDIA_PATH.exec(video)![1]} and owner_id = ${me.id} and content_type like 'video/%'`;
    if (!mine) throw new HTTPError('Upload your video again, then retry.', { status: 400 });
  }

  let community: string | null = null;
  if (body.community != null) {
    const slug = typeof body.community === 'string' ? body.community.toLowerCase() : '';
    const [found] = await sql`select id from public.communities where lower(slug) = ${slug}`;
    if (!found) throw new HTTPError('That community doesn’t exist.', { status: 404 });
    community = found.id as string;
  }

  // Quote and poll (both need the bookmarks/quotes/polls migration).
  const quoteOf = typeof body.quote_of === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.quote_of) ? body.quote_of : null;
  if (body.quote_of != null && !quoteOf) throw new HTTPError('Invalid quote.', { status: 400 });
  let poll: { options: string[]; hours: number } | null = null;
  if (body.poll != null) {
    const raw = body.poll as { options?: unknown; hours?: unknown };
    const options = Array.isArray(raw.options) ? raw.options.map(option => (typeof option === 'string' ? option.replace(/\s+/g, ' ').trim() : '')) : [];
    if (options.length < 2 || options.length > 4 || options.some(option => !option || option.length > 80)) throw new HTTPError('A poll needs 2 to 4 options of up to 80 characters.', { status: 400 });
    if (new Set(options.map(option => option.toLowerCase())).size !== options.length) throw new HTTPError('Poll options must be different from each other.', { status: 400 });
    const hours = Number(raw.hours);
    if (!POLL_HOURS.includes(hours)) throw new HTTPError('Choose how long the poll runs.', { status: 400 });
    if (!parts[0].content) throw new HTTPError('Ask your question in the post text.', { status: 400 });
    poll = { options, hours };
  }
  if (quoteOf || poll) {
    const [ready] = await sql`select to_regclass('public.polls') is not null as ok`;
    if (!ready?.ok) throw new HTTPError('Quotes and polls aren’t available yet. Please try again soon.', { status: 503 });
  }
  if (quoteOf) {
    const [target] = await sql`select public.is_blocked_between(user_id, ${me.id}) as blocked from public.posts where id = ${quoteOf}`;
    if (!target) throw new HTTPError('The post you are quoting no longer exists.', { status: 404 });
    if (target.blocked) throw new HTTPError('You can’t quote this account.', { status: 403 });
    await refuseIfSubscribersOnly(quoteOf, 'quoted');
  }
  if (poll) for (const option of poll.options) await enforceCivility(me.id, 'post', option);

  // A subscribers-only post: one plain post by a creator whose plan is switched on.
  let subscribersOnly = false;
  if (body.subscribers_only != null && body.subscribers_only !== false) {
    if (body.subscribers_only !== true) throw new HTTPError('Invalid request.', { status: 400 });
    if (!(await subscriptionsReady())) throw new HTTPError('Posts for subscribers aren’t available yet.', { status: 503 });
    if (parts.length > 1 || community || quoteOf || poll) throw new HTTPError('A subscribers-only post is a single post: no thread, community, quote or poll.', { status: 400 });
    const [plan] = await sql`select active from public.creator_plans where creator_id = ${me.id}`;
    if (!plan?.active) throw new HTTPError('Switch on your subscription plan first (Creator page).', { status: 403 });
    subscribersOnly = true;
  }

  return { subscribersOnly, parts, video, community, quoteOf, poll, threads: features.threads };
};

/** Checks and publishes a post (or thread) for member `me`, tells anyone it mentions, and returns it. */
export const createPost = async (me: { id: string }, body: PostBody) => {
  const { subscribersOnly, parts, video, community, quoteOf, poll, threads } = await checkPost(me, body);
  try {
    let rootId: string;
    if (subscribersOnly) {
      // Created and locked in one step, so it is never visible unlocked, even for an instant.
      const [created] = await sql`select public.create_subscribers_post(${me.id}, ${JSON.stringify(parts)}::jsonb) as id`;
      rootId = created.id as string;
    } else if (threads) {
      const [created] = await sql`select public.create_post_thread(${me.id}, ${community}, ${JSON.stringify(parts)}::jsonb) as id`;
      rootId = created.id as string;
    } else {
      if (video) throw new HTTPError('Video posts aren’t available yet.', { status: 503 });
      // The original single post, for a database without the new columns.
      const [created] = await sql`insert into public.posts (user_id, content, image_url) values (${me.id}, ${parts[0].content}, ${parts[0].images[0] ?? null}) returning id`;
      rootId = created.id as string;
    }
    if (quoteOf || poll) {
      try {
        if (quoteOf) await sql`update public.posts set quote_of = ${quoteOf} where id = ${rootId}`;
        if (poll) await sql`insert into public.polls (post_id, options, closes_at) values (${rootId}, ${poll.options}, now() + make_interval(hours => ${poll.hours}))`;
      } catch (error) {
        // Never leave a post without the quote or poll it was meant to have.
        await sql`delete from public.posts where id = ${rootId} or thread_root_id = ${rootId}`.catch(() => undefined);
        throw error;
      }
    }
    // The author sees their own post in full, locked or not.
    const [row] = (await subscriptionsReady())
      ? await sql`select public.post_json_v(po, ${me.id}) as post from public.posts po where po.id = ${rootId}`
      : await sql`select public.post_json(po) as post from public.posts po where po.id = ${rootId}`;
    // A subscribers-only post doesn't quote its words in a mention or a bell alert: only subscribers hear about it.
    if (!subscribersOnly) for (const part of parts) if (part.content) await notifyMentions(me.id, part.content, `/post/${rootId}`);
    // Followers who rang their bell (posts in a community are for its members, so they don't).
    if (!community) await notifyBell(me.id, 'post', { postId: rootId, subscribersOnly, text: subscribersOnly ? 'A new post for subscribers' : parts[0].content.slice(0, 100) || (video ? 'Posted a video' : parts[0].images.length ? 'Posted a picture' : undefined) });
    return row.post;
  } catch (error) {
    const code = (error as { code?: string }).code;
    // Raised by the database: not a member of the community.
    if (code === '42501') throw new HTTPError((error as Error).message, { status: 403 });
    if (code === '23514') throw new HTTPError((error as Error).message, { status: 400 });
    throw error;
  }
};

const MAX_SCHEDULED = 20;

/** Checks a post now and keeps it until publish_at (2 minutes to 30 days ahead). */
export const schedulePost = async (me: { id: string }, body: PostBody) => {
  await requireExtras('Scheduling posts');
  const at = typeof body.publish_at === 'string' ? new Date(body.publish_at) : null;
  if (!at || Number.isNaN(at.getTime())) throw new HTTPError('Choose when to publish.', { status: 400 });
  const ahead = at.getTime() - Date.now();
  if (ahead < 2 * 60_000) throw new HTTPError('Pick a time at least 2 minutes from now.', { status: 400 });
  if (ahead > 30 * 86_400_000) throw new HTTPError('You can schedule up to 30 days ahead.', { status: 400 });
  await checkPost(me, body);
  const [{ pending }] = await sql`select count(*)::int as pending from public.scheduled_posts where user_id = ${me.id}`;
  if ((pending as number) >= MAX_SCHEDULED) throw new HTTPError(`You can have up to ${MAX_SCHEDULED} scheduled posts.`, { status: 400 });
  const { publish_at: _, ...saved } = body;
  const [row] = await sql`insert into public.scheduled_posts (user_id, body, publish_at) values (${me.id}, ${JSON.stringify(saved)}::jsonb, ${at.toISOString()}) returning id, publish_at`;
  return { scheduled: { id: row.id as string, publish_at: new Date(row.publish_at as string).toISOString() } };
};

/**
 * Publishes scheduled posts that are due. Vercel has no minute-by-minute timer on this plan, so this runs
 * whenever the feed is fetched (every member's app does that every few seconds). Each due row is claimed
 * by deleting it, so two requests never publish the same post; one that fails comes back with the reason.
 */
export const publishDuePosts = async () => {
  if (!(await extrasReady())) return;
  const due = await sql`
    delete from public.scheduled_posts where id in (
      select id from public.scheduled_posts where publish_at <= now() and failed_reason is null order by publish_at limit 5)
    returning id, user_id, body, publish_at, created_at`;
  for (const row of due) {
    try {
      const [{ allowed }] = await sql`select public.has_permission(${row.user_id}, 'post.create') as allowed`;
      if (!allowed) throw new HTTPError('Your account can’t post right now.', { status: 403 });
      await createPost({ id: row.user_id as string }, row.body as PostBody);
    } catch (error) {
      const reason = (error instanceof Error && error.message ? error.message : 'It could not be published.').slice(0, 300);
      await sql`
        insert into public.scheduled_posts (id, user_id, body, publish_at, created_at, failed_reason)
        values (${row.id}, ${row.user_id}, ${JSON.stringify(row.body)}::jsonb, ${row.publish_at}, ${row.created_at}, ${reason})`.catch(() => undefined);
    }
  }
};
