import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { sql } from '../../../utils/db';
import { withFeedFeatures } from '../../../utils/feed';
import { LEAN_POST, unlessUnchanged } from '../../../utils/lean';
import { publishDuePosts } from '../../../utils/posting';
import { postJson, viewerIdOf } from '../../../utils/subscriptions';

// Newest posts with authors, likes, reposts, the reply count and the newest reply. ?limit= (1–500,
// default 50). The home feed shows first posts only: the follow-ups of a thread open from their first
// post, and posts made inside a community stay in that community. With ?v= (from the last answer), an
// unchanged feed answers { unchanged: true } so polling costs almost nothing.
export default defineHandler(async (event) => {
  const limit = Math.min(Math.max(Number(getQuery(event).limit) || 50, 1), 500);
  // Scheduled posts that are due go out first, so they appear in this very answer.
  await publishDuePosts().catch(error => console.error('Scheduled posts', error));
  // Subscribers-only posts show in full to their author and subscribers, as a locked card to everyone else.
  const pj = await postJson(await viewerIdOf(event), 2);
  const rows = await withFeedFeatures(features => {
    const where = [features.threads && 'po.thread_root_id is null', features.communities && 'po.community_id is null'].filter(Boolean).join(' and ');
    return sql.query(`select ${LEAN_POST} as post from (select ${pj.expr} as p, po.created_at, po.id from public.posts po ${where ? `where ${where}` : ''} order by po.created_at desc, po.id desc limit $1) feed order by created_at desc, id desc`, [limit + 1, ...pj.params]);
  });
  event.res.headers.set('Cache-Control', 'no-store');
  return unlessUnchanged(event, { items: rows.slice(0, limit).map(row => row.post), hasMore: rows.length > limit });
});
