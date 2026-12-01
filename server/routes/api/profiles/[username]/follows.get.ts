import { defineHandler } from 'nitro';
import { HTTPError, getQuery, getRouterParam } from 'nitro/h3';
import { getViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';

// ?kind=followers|following&offset=0 → { items: [{ id, username, display_name, avatar_url, bio }], hasMore }
// The people who follow a member, or the people a member follows, newest first, 30 at a time. Guests can read it.
// Members you have blocked (or who blocked you) and suspended accounts are left out.
const PAGE = 30;

export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const username = getRouterParam(event, 'username', { decode: true }) ?? '';
  if (!username || username.length > 64) throw new HTTPError('Profile not found', { status: 404 });
  const query = getQuery(event);
  const kind = query.kind === 'following' ? 'following' : 'followers';
  const offset = Math.max(0, Math.min(10_000, Math.floor(Number(query.offset) || 0)));

  const [target] = await sql`select id from public.profiles where lower(username) = lower(${username})`;
  if (!target) throw new HTTPError('Profile not found', { status: 404 });
  const viewer = await getViewer(event).catch(() => null);
  const me = viewer?.profile.id ?? null;

  // "followers": the member is being followed, so list who follows. "following": the reverse.
  const [anchor, other] = kind === 'followers' ? ['following_id', 'follower_id'] : ['follower_id', 'following_id'];
  const rows = await sql.query(
    `select p.id, p.username, p.display_name, p.bio, public.avatar_src(p) as avatar_url
     from public.follows f
     join public.profiles p on p.id = f.${other}
     where f.${anchor} = $1
       and not public.is_suspended(p.id)
       and ($2::uuid is null or not public.is_blocked_between($2::uuid, p.id))
     order by f.created_at desc, p.id
     limit ${PAGE + 1} offset $3`,
    [target.id, me, offset],
  );
  return { items: rows.slice(0, PAGE), hasMore: rows.length > PAGE };
});
