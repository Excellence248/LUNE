import { defineHandler } from 'nitro';
import { HTTPError, getQuery } from 'nitro/h3';
import { ARTICLES_PAGE, articlesReady, hasTick } from '../../../utils/articles';
import { getViewer, requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';

// Articles, newest first, without their full text.
//   ?feed=latest (default) | following | mine (your drafts and published ones)   ?author=<username>   ?page=0…
// → { available, can_write, items, hasMore }. Anyone can read published articles; can_write says whether the
// caller has a tick.
export default defineHandler(async (event) => {
  const query = getQuery(event) as Record<string, string | undefined>;
  event.res.headers.set('Cache-Control', 'no-store');
  if (!(await articlesReady())) return { available: false, can_write: false, items: [], hasMore: false };
  const feed = query.feed ?? 'latest';
  if (!['latest', 'following', 'mine'].includes(feed)) throw new HTTPError('Unknown list.', { status: 400 });
  const me = (feed === 'latest' ? await getViewer(event) : await requireViewer(event))?.profile.id ?? null;
  const author = query.author && /^[A-Za-z0-9_]{3,64}$/.test(query.author) ? query.author : null;
  if (query.author && !author) throw new HTTPError('Unknown member.', { status: 400 });
  const offset = Math.min(Math.max(Number.parseInt(query.page ?? '0', 10) || 0, 0), 500) * ARTICLES_PAGE;
  const rows = await sql`
    select a.id, a.user_id, a.title, a.subtitle, a.cover_url, a.words, left(a.body, 400) as excerpt, a.updated_at, a.published_at, a.edited_at, a.removed_at,
      public.author_json(p) as author,
      (select count(*)::int from public.article_likes l where l.article_id = a.id) as likes,
      exists (select 1 from public.article_likes l where l.article_id = a.id and l.user_id = ${me}) as liked
    from public.articles a join public.profiles p on p.id = a.user_id
    where case when ${feed} = 'mine' then a.user_id = ${me}
      else a.published_at is not null and a.removed_at is null
        and (${me}::uuid is null or not public.is_blocked_between(a.user_id, ${me}))
        and (${author}::text is null or lower(p.username) = lower(${author}))
        and (${feed} <> 'following' or exists (select 1 from public.follows f where f.follower_id = ${me} and f.following_id = a.user_id))
      end
    order by case when ${feed} = 'mine' then a.updated_at else a.published_at end desc, a.id desc
    limit ${ARTICLES_PAGE + 1} offset ${offset}`;
  return { available: true, can_write: me ? await hasTick(me) : false, items: rows.slice(0, ARTICLES_PAGE), hasMore: rows.length > ARTICLES_PAGE };
});
