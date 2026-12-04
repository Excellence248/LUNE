import { defineHandler } from 'nitro';
import { sql } from '../../utils/db';
import { lockedSql } from '../../utils/subscriptions';

// The hashtags used in the most posts over the last 7 days (counting each post once, and each person's
// posts at most 3 times, so one account can't push a tag up on its own). Cached for 5 minutes.
let cache: { at: number; items: unknown[] } | null = null;

export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'public, max-age=120');
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) return { items: cache.items };
  // Subscribers-only posts don't count: their hashtags would give their text away.
  const items = await sql.query(`
    with tags as (
      select distinct po.id as post_id, po.user_id, lower(m[1]) as tag
      from public.posts po, regexp_matches(po.content, '(?:^|[^A-Za-z0-9_&])#([A-Za-z][A-Za-z0-9_]{1,49})', 'g') as m
      where po.created_at > now() - interval '7 days' and not (${await lockedSql()})
    ),
    capped as (
      select tag, user_id, least(count(*), 3) as posts from tags group by tag, user_id
    )
    select tag, sum(posts)::int as posts, count(distinct user_id)::int as people
    from capped group by tag
    order by sum(posts) desc, count(distinct user_id) desc, tag
    limit 8`);
  cache = { at: Date.now(), items };
  return { items };
});
