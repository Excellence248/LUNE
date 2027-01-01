import { defineHandler } from 'nitro';
import { HTTPError, getQuery } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { isUuid } from '../../../utils/calls';
import { sql } from '../../../utils/db';
import { withFeedFeatures } from '../../../utils/feed';
import { LEAN_POST } from '../../../utils/lean';
import { publishDuePosts } from '../../../utils/posting';
import { hashtagsIn, rank, type Taste } from '../../../utils/ranking';
import { newsReady } from '../../../utils/ready';
import { lockedSql, postJson } from '../../../utils/subscriptions';

const PAGE = 30, CANDIDATES = 500, KEPT = 300;
const count = (rows: Record<string, unknown>[], tag = false) => {
  const map = new Map<string, number>();
  for (const row of rows) for (const key of tag ? hashtagsIn(row.content as string) : [row.author as string]) map.set(key, (map.get(key) ?? 0) + Number(row.weight));
  return map;
};

// The caller's own feed, most interesting first (see utils/ranking.ts).
//   without ?ids: { available, items: the first posts, ids: everything after them, in order }
//   ?ids=a,b,c (up to 30): { items } those posts, in that order, as the page scrolls
export default defineHandler(async (event) => {
  const { profile: me } = await requireViewer(event);
  event.res.headers.set('Cache-Control', 'no-store');
  if (!(await newsReady())) return { available: false, items: [], ids: [] };

  const wanted = getQuery(event).ids;
  let order: string[];
  if (wanted !== undefined) {
    order = String(wanted).split(',').slice(0, PAGE);
    if (!order.every(isUuid)) throw new HTTPError('Invalid request.', { status: 400 });
  } else {
    await publishDuePosts().catch(error => console.error('Scheduled posts', error));
    const locked = await lockedSql();
    const [rows, liked, replied, reposted, follows, less] = await Promise.all([
      withFeedFeatures(features => sql.query(
        `select po.id, po.user_id as author, case when ${locked} then '' else po.content end as content, extract(epoch from now() - po.created_at)::float / 3600 as age,
           (select count(*)::int from public.likes l where l.post_id = po.id) as likes,
           (select count(*)::int from public.replies r where r.post_id = po.id) as replies,
           (select count(*)::int from public.reposts s where s.post_id = po.id) as reposts,
           exists (select 1 from public.post_seen v where v.post_id = po.id and v.user_id = $1 and v.seen_at < now() - interval '10 minutes') as seen
         from public.posts po
         where not public.is_blocked_between(po.user_id, $1)
           and not exists (select 1 from public.feed_less f where f.post_id = po.id and f.user_id = $1)
           ${features.threads ? 'and po.thread_root_id is null' : ''} ${features.communities ? 'and po.community_id is null' : ''}
         order by po.created_at desc limit ${CANDIDATES}`, [me.id])),
      sql`select p.user_id as author, p.content, 1 as weight from public.likes l join public.posts p on p.id = l.post_id where l.user_id = ${me.id} and p.user_id <> ${me.id} order by l.created_at desc limit 200`,
      sql`select p.user_id as author, p.content, 3 as weight from public.replies r join public.posts p on p.id = r.post_id where r.user_id = ${me.id} and p.user_id <> ${me.id} order by r.created_at desc limit 100`,
      sql`select p.user_id as author, p.content, 2 as weight from public.reposts r join public.posts p on p.id = r.post_id where r.user_id = ${me.id} and p.user_id <> ${me.id} order by r.created_at desc limit 100`,
      sql`select following_id from public.follows where follower_id = ${me.id}`,
      sql`select p.user_id as author, p.content, 1 as weight from public.feed_less f join public.posts p on p.id = f.post_id where f.user_id = ${me.id} and f.created_at > now() - interval '90 days' order by f.created_at desc limit 100`,
    ]);
    const liking = [...liked, ...replied, ...reposted];
    const taste: Taste = {
      authors: count(liking), tags: count(liking, true), following: new Set(follows.map(row => row.following_id as string)),
      lessAuthors: count(less), lessTags: count(less, true),
    };
    order = rank(rows.map(row => ({
      id: row.id as string, author: row.author as string, tags: hashtagsIn(row.content as string), ageHours: Number(row.age),
      likes: row.likes as number, replies: row.replies as number, reposts: row.reposts as number, seen: !!row.seen, mine: row.author === me.id,
    })), taste).slice(0, KEPT);
  }

  const now = order.slice(0, PAGE);
  const pj = await postJson(me.id, 2);
  const rows = now.length ? await sql.query(
    `select id, ${LEAN_POST} as post from (select ${pj.expr} as p, po.id from public.posts po where po.id = any($1::uuid[]) and not public.is_blocked_between(po.user_id, $${pj.params.length + 2}::uuid)) feed`, [now, ...pj.params, me.id]) : [];
  const byId = new Map(rows.map(row => [row.id as string, row.post]));
  return { available: true, items: now.flatMap(id => byId.get(id) ?? []), ids: order.slice(PAGE) };
});
