import { sql } from './db';
import { nameOf, pushTo } from './push';

/** True once migration 20261205_profile_bells.sql is applied (looked up at most once a minute). */
let cached: { at: number; ready: boolean } | null = null;
export const bellsReady = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 60_000)) return cached.ready;
  const [row] = await sql`select to_regclass('public.profile_bells') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

/** One post, story or live room reaches at most this many people, so a very popular account can't hold a request up. */
const MAX_RECIPIENTS = 300;

type Kind = 'post' | 'story' | 'live';
const COLUMN: Record<Kind, string> = { post: 'posts', story: 'stories', live: 'live' };

/**
 * Tells the followers who rang `authorId`'s bell about something new: an item in their Activity list and a push.
 * Only people who still follow them, who asked for this kind of thing, and who haven't blocked them (or been blocked).
 * Never throws: a failed alert must not stop the post, story or room it is about.
 */
export const notifyBell = async (authorId: string, kind: Kind, { postId, link, text, subscribersOnly }: { postId?: string; link?: string; text?: string; subscribersOnly?: boolean }) => {
  try {
    if (!(await bellsReady())) return;
    // A host reconnecting must not ring everyone again.
    if (kind === 'live') {
      const [recent] = await sql`select 1 from public.notifications where actor_id = ${authorId} and type = 'bell_live' and created_at > now() - interval '30 minutes' limit 1`;
      if (recent) return;
    }
    // The column name comes from the fixed table above, never from a request.
    const recipients = await sql.query(
      `insert into public.notifications (user_id, actor_id, type, post_id, link)
       select pb.follower_id, $1, $2, $3, $4 from public.profile_bells pb
       where pb.target_id = $1 and pb.${COLUMN[kind]}
         and exists (select 1 from public.follows f where f.follower_id = pb.follower_id and f.following_id = $1)
         and not public.is_blocked_between(pb.follower_id, $1)
         ${subscribersOnly ? 'and public.is_subscribed(pb.follower_id, $1)' : ''}
       order by pb.created_at limit ${MAX_RECIPIENTS}
       returning user_id`,
      [authorId, `bell_${kind}`, postId ?? null, link ?? null],
    );
    if (!recipients.length) return;
    const { name, username } = await nameOf(authorId);
    const message = kind === 'post'
      ? { title: `${name} posted`, body: text?.trim() || 'Open Lune to see it', url: `/post/${postId}` }
      : kind === 'story'
        ? { title: `${name} added to their story`, body: 'Tap to watch', url: link || '/' }
        : { title: `${name} is live`, body: text?.trim() || 'Tap to join the room', url: link || `/profile/${encodeURIComponent(username)}` };
    await Promise.allSettled(recipients.map(row => pushTo(row.user_id as string, { ...message, tag: `bell:${authorId}:${kind}`, category: 'bells' })));
  } catch { /* a failed alert never blocks what it is about */ }
};
