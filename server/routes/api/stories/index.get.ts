import { defineHandler } from 'nitro';
import { getViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { extrasReady } from '../../../utils/extras';

interface StoryRow { id: string; user_id: string; media_url: string | null; content: string; background: string; created_at: string; expires_at: string; seen: boolean; view_count: number | null; username: string; display_name: string; avatar_url: string }

// Stories from the last 24 hours by the caller and the people they follow, one group per author: your own
// first, then authors with stories you haven't seen, newest first. Each story says whether you've seen it;
// your own also say how many people have. available: false until the social extras migration has run.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const viewer = await getViewer(event);
  if (!(await extrasReady())) return { available: false, groups: [] };
  if (!viewer) return { available: true, groups: [] };
  const me = viewer.profile.id;
  const rows = (await sql`
    select s.id, s.user_id, s.media_url, s.content, s.background, s.created_at, s.expires_at,
      exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = ${me}) as seen,
      case when s.user_id = ${me} then (select count(*)::int from public.story_views v where v.story_id = s.id) end as view_count,
      p.username, p.display_name, public.avatar_src(p) as avatar_url
    from public.stories s join public.profiles p on p.id = s.user_id
    where s.expires_at > now()
      and (s.user_id = ${me} or exists (select 1 from public.follows f where f.follower_id = ${me} and f.following_id = s.user_id))
      and not public.is_blocked_between(${me}, s.user_id)
    order by s.created_at`) as StoryRow[];
  const groups = new Map<string, { user: { id: string; username: string; display_name: string; avatar_url: string }; stories: Omit<StoryRow, 'username' | 'display_name' | 'avatar_url'>[] }>();
  for (const { username, display_name, avatar_url, ...story } of rows) {
    const group = groups.get(story.user_id) ?? { user: { id: story.user_id, username, display_name, avatar_url }, stories: [] };
    group.stories.push({ ...story, seen: story.seen || story.user_id === me });
    groups.set(story.user_id, group);
  }
  const latest = (group: { stories: { created_at: string }[] }) => new Date(group.stories[group.stories.length - 1].created_at).getTime();
  const list = [...groups.values()].map(group => ({ ...group, all_seen: group.stories.every(story => story.seen) }));
  list.sort((a, b) => Number(b.user.id === me) - Number(a.user.id === me) || Number(a.all_seen) - Number(b.all_seen) || latest(b) - latest(a));
  return { available: true, groups: list };
});
