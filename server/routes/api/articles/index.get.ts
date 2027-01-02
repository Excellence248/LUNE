import { defineHandler } from 'nitro';
import { HTTPError, getQuery } from 'nitro/h3';
import { ARTICLES_PAGE, articlesReady, hasTick, openTo } from '../../../utils/articles';
import { getViewer, requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { newsReady } from '../../../utils/ready';

// Articles, newest first, without their full text.
//   ?feed=latest (default) | following | mine (your drafts and published ones) | saved (your reading list)   ?author=<username>   ?page=0…
// → { available, can_write, items, hasMore }. Anyone can read published articles; can_write says whether the
// caller has a tick.
export default defineHandler(async (event) => {
  const query = getQuery(event) as Record<string, string | undefined>;
  event.res.headers.set('Cache-Control', 'no-store');
  if (!(await articlesReady())) return { available: false, can_write: false, items: [], hasMore: false };
  const feed = query.feed ?? 'latest';
  if (!['latest', 'following', 'mine', 'saved'].includes(feed)) throw new HTTPError('Unknown list.', { status: 400 });
  const me = (feed === 'latest' ? await getViewer(event) : await requireViewer(event))?.profile.id ?? null;
  const author = query.author && /^[A-Za-z0-9_]{3,64}$/.test(query.author) ? query.author : null;
  if (query.author && !author) throw new HTTPError('Unknown member.', { status: 400 });
  const offset = Math.min(Math.max(Number.parseInt(query.page ?? '0', 10) || 0, 0), 500) * ARTICLES_PAGE;
  const news = await newsReady();
  const rows = feed === 'saved' && !news ? [] : await sql.query(
    `select a.id, a.user_id, a.title, a.subtitle, a.cover_url, a.words, ${news ? 'left(a.body, case when a.price_usdc is null then 400 else least(250, length(a.body) / 2) end)' : 'left(a.body, 400)'} as excerpt, a.updated_at, a.published_at, a.edited_at, a.removed_at,
      public.author_json(p) as author,
      (select count(*)::int from public.article_likes l where l.article_id = a.id) as likes,
      exists (select 1 from public.article_likes l where l.article_id = a.id and l.user_id = $2::uuid) as liked
      ${news ? ', a.price_usdc::float as price, public.bought_article(a.id, $2::uuid) as bought, s.created_at is not null as saved' : ''}
    from public.articles a join public.profiles p on p.id = a.user_id
    ${news ? 'left join public.article_saves s on s.article_id = a.id and s.user_id = $2::uuid' : ''}
    where case when $1 = 'mine' then a.user_id = $2::uuid
      when $1 = 'saved' then ${news ? `s.created_at is not null and ${openTo(true)}` : 'false'}
      else a.published_at is not null and a.removed_at is null
        and ($2::uuid is null or not public.is_blocked_between(a.user_id, $2::uuid))
        and ($3::text is null or lower(p.username) = lower($3))
        and ($1 <> 'following' or exists (select 1 from public.follows f where f.follower_id = $2::uuid and f.following_id = a.user_id))
      end
    order by case when $1 = 'mine' then a.updated_at ${news ? "when $1 = 'saved' then s.created_at" : ''} else a.published_at end desc, a.id desc
    limit ${ARTICLES_PAGE + 1} offset ${offset}`, [feed, me, author]);
  return { available: true, can_write: me ? await hasTick(me) : false, items: rows.slice(0, ARTICLES_PAGE), hasMore: rows.length > ARTICLES_PAGE };
});
