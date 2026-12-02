import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { requireExtras } from '../../../../utils/extras';

// Who has watched one of the caller's own stories, most recent first.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  await requireExtras('Stories');
  const id = uuidParam(getRouterParam(event, 'id'));
  const [own] = await sql`select 1 from public.stories where id = ${id} and user_id = ${profile.id}`;
  if (!own) throw new HTTPError('Only the author can see who watched a story.', { status: 404 });
  const items = await sql`
    select p.id, p.username, p.display_name, public.avatar_src(p) as avatar_url, v.viewed_at
    from public.story_views v join public.profiles p on p.id = v.viewer_id
    where v.story_id = ${id} order by v.viewed_at desc limit 500`;
  return { items };
});
