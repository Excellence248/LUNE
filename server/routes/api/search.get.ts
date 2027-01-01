import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { getViewer } from '../../utils/auth';
import { sql } from '../../utils/db';
import { feedFeatures } from '../../utils/feed';
import { clientIp, rateLimit } from '../../utils/limits';
import { lockedSql } from '../../utils/subscriptions';

// ?q= searches post text (a leading # finds hashtags) and communities. People come from /api/profiles?q=.
// ?sort=latest (default) or top (most liked and replied to), ?offset= for the next page.
// Returns { posts, communities, hasMore }: 20 posts a page (first posts only); communities come with the first page.
const PAGE = 20;
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const query = getQuery(event) as Record<string, string | undefined>;
  const q = (query.q ?? '').trim().slice(0, 64);
  const top = query.sort === 'top';
  const offset = Math.max(0, Math.min(500, Math.floor(Number(query.offset) || 0)));
  if (q.replace(/^[#@]/, '').length < 2) return { posts: [], communities: [], hasMore: false };
  const features = await feedFeatures();
  const viewer = await getViewer(event);
  const me = viewer?.profile.id ?? null;
  // A text search reads many posts, and guests can use it too.
  await rateLimit('search', me ?? clientIp(event));
  const term = q.replace(/^[#@]/, '');
  const like = `%${term.replace(/[\\%_]/g, c => `\\${c}`)}%`;
  // "#solana" must match the whole tag, not "#solanaX".
  const tag = q.startsWith('#') ? `(^|[^A-Za-z0-9_])#${term.replace(/[^A-Za-z0-9_]/g, '')}([^A-Za-z0-9_]|$)` : null;

  const where = ['true'];
  const params: unknown[] = [];
  if (tag) { params.push(tag); where.push(`po.content ~* $${params.length}`); } else { params.push(like); where.push(`po.content ilike $${params.length}`); }
  // A subscribers-only post is never found by its text (that would give its words away).
  where.push(`not (${await lockedSql()})`);
  if (features.threads) where.push('po.thread_root_id is null');
  if (features.communities) where.push('po.community_id is null');
  params.push(me);
  where.push(`not exists (select 1 from public.blocks b where (b.blocker_id = $${params.length}::uuid and b.blocked_id = po.user_id) or (b.blocked_id = $${params.length}::uuid and b.blocker_id = po.user_id))`);
  // "Top" means the most liked and replied to (a reply counts double), newest first among equals.
  const order = top
    ? '((select count(*) from public.likes l where l.post_id = po.id) + 2 * (select count(*) from public.replies r where r.post_id = po.id)) desc, po.created_at desc, po.id'
    : 'po.created_at desc, po.id';
  const rows = await sql.query(`select public.post_json(po) as post from public.posts po where ${where.join(' and ')} order by ${order} limit ${PAGE + 1} offset ${offset}`, params);
  const posts = rows.slice(0, PAGE);

  const communities = features.communities && offset === 0 ? await sql`
    select c.id, c.slug, c.name, c.description, c.avatar_url, c.cover_url, c.created_at,
      (select count(*)::int from public.community_members m where m.community_id = c.id) as member_count,
      (select m.role from public.community_members m where m.community_id = c.id and m.profile_id = ${me}::uuid) as viewer_role
    from public.communities c
    where c.name ilike ${like} or c.slug ilike ${like} or c.description ilike ${like}
    order by member_count desc limit 12` : [];
  return { posts: posts.map(row => row.post), communities, hasMore: rows.length > PAGE };
});
