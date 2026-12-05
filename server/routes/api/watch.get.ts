import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { sql } from '../../utils/db';
import { withFeedFeatures } from '../../utils/feed';
import { LEAN_POST } from '../../utils/lean';
import { lockedSql, postJson, viewerIdOf } from '../../utils/subscriptions';

// Video posts, newest first, for the full-screen Watch feed: 8 at a time. ?before=<created_at of the last one you
// have> loads the next 8. Subscribers-only videos are left out unless you may watch them, and so are replies,
// follow-ups in a thread and community posts.
export default defineHandler(async (event) => {
  const query = getQuery(event);
  const raw = typeof query.before === 'string' ? Date.parse(query.before) : NaN;
  const before = Number.isFinite(raw) ? new Date(raw).toISOString() : null;
  const pj = await postJson(await viewerIdOf(event), 3);
  const locked = await lockedSql('po');
  const rows = await withFeedFeatures(features => {
    const where = [
      'po.video_url is not null',
      `($2::timestamptz is null or po.created_at < $2::timestamptz)`,
      features.threads && 'po.thread_root_id is null',
      features.communities && 'po.community_id is null',
    ].filter(Boolean).join(' and ');
    // Locked posts are redacted by post_json for non-subscribers; hide them here too, so the feed has no empty cards.
    // A guest ($3 is null) never gets a locked video; a member gets it only if they may watch it.
    const viewable = pj.params.length ? `(not ${locked} or ($3::uuid is not null and public.can_view_post(po.id, $3::uuid)))` : `not ${locked}`;
    return sql.query(
      `select ${LEAN_POST} as post, created_at from (select ${pj.expr} as p, po.created_at from public.posts po where ${where} and ${viewable} order by po.created_at desc, po.id desc limit $1) v order by created_at desc`,
      [9, before, ...pj.params]);
  });
  event.res.headers.set('Cache-Control', 'no-store');
  return { items: rows.slice(0, 8).map(row => row.post), hasMore: rows.length > 8 };
});
