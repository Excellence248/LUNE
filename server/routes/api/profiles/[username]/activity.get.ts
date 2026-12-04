import { defineHandler } from 'nitro';
import { HTTPError, getQuery, getRouterParam } from 'nitro/h3';
import { sql } from '../../../../utils/db';
import { withFeedFeatures } from '../../../../utils/feed';
import { lockedSql, postJson, viewerIdOf } from '../../../../utils/subscriptions';

// A member's posts (?kind=posts), the posts they reposted (?kind=reposts), their posts with pictures
// (?kind=media), or their replies with the post each one answers (?kind=replies), newest first.
// ?limit= up to 200.
export default defineHandler(async (event) => {
  const username = getRouterParam(event, 'username', { decode: true }) ?? '';
  const query = getQuery(event) as Record<string, string | undefined>;
  const limit = Math.min(Math.max(Number(query.limit) || 30, 1), 200);
  const [profile] = await sql`select id from public.profiles where lower(username) = lower(${username})`;
  if (!profile) throw new HTTPError('Profile not found', { status: 404 });
  event.res.headers.set('Cache-Control', 'no-store');
  const viewer = await viewerIdOf(event);
  const locked = await lockedSql();

  if (query.kind === 'replies') {
    // The post a reply answers is shown as a short snippet: never the text of a subscribers-only post.
    const replies = await sql.query(`
      select public.reply_json(r) as reply,
        jsonb_build_object('id', po.id, 'content', case when ${locked} then '' else left(po.content, 160) end, 'author', (select a.username from public.profiles a where a.id = po.user_id)) as post
      from public.replies r join public.posts po on po.id = r.post_id
      where r.user_id = $1
      order by r.created_at desc, r.id desc limit $2`, [profile.id, limit + 1]);
    return { items: replies.slice(0, limit), hasMore: replies.length > limit };
  }
  if (query.kind === 'media') {
    const pj = await postJson(viewer, 3);
    const media = await withFeedFeatures(features => sql.query(
      `select ${pj.expr} as post from public.posts po
       where po.user_id = $1 and (coalesce(po.image_url, '') <> '' ${features.images ? "or cardinality(po.image_urls) > 0" : ''})
       order by po.created_at desc, po.id desc limit $2`, [profile.id, limit + 1, ...pj.params]));
    return { items: media.slice(0, limit).map(row => row.post), hasMore: media.length > limit };
  }

  const pj = await postJson(viewer, 3);
  const rows = query.kind === 'reposts'
    ? await sql.query(`
        select ${pj.expr} as post from public.reposts r join public.posts po on po.id = r.post_id
        where r.user_id = $1 order by r.created_at desc, po.id desc limit $2`, [profile.id, limit + 1, ...pj.params])
    // First posts only: the follow-ups of a thread open from their first post. A pinned post comes first.
    : await withFeedFeatures(async features => {
        const [pinning] = await sql`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'pinned_post_id') as ok`;
        const pinned = pinning?.ok ? '(select pr.pinned_post_id from public.profiles pr where pr.id = $1)' : 'null::uuid';
        return sql.query(
          `select ${pj.expr} || jsonb_build_object('pinned', po.id is not distinct from ${pinned}) as post from public.posts po
           where po.user_id = $1 ${features.threads ? 'and po.thread_root_id is null' : ''}
           order by (po.id is not distinct from ${pinned}) desc, po.created_at desc, po.id desc limit $2`, [profile.id, limit + 1, ...pj.params]);
      });
  event.res.headers.set('Cache-Control', 'no-store');
  return { items: rows.slice(0, limit).map(row => row.post), hasMore: rows.length > limit };
});
