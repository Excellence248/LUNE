import { defineHandler } from 'nitro';
import { getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { extrasReady } from '../../../../utils/extras';
import { rateLimit } from '../../../../utils/limits';

// Records that the caller watched a story (never their own), so its author can see who did.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('views', profile.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  if (!(await extrasReady())) return { ok: false };
  await sql`
    insert into public.story_views (story_id, viewer_id)
    select s.id, ${profile.id} from public.stories s
    where s.id = ${id} and s.user_id <> ${profile.id} and s.expires_at > now() and not public.is_blocked_between(s.user_id, ${profile.id})
    on conflict do nothing`;
  return { ok: true };
});
