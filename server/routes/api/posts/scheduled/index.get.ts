import { defineHandler } from 'nitro';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { extrasReady } from '../../../../utils/extras';
import { publishDuePosts } from '../../../../utils/posting';

// The caller's scheduled posts, soonest first: when each goes out, a short preview, and why it failed
// (when publishing it was refused, for example because a picture was deleted).
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  if (!(await extrasReady())) return { items: [] };
  await publishDuePosts().catch(() => undefined);
  const rows = await sql`
    select id, publish_at, failed_reason,
      left(coalesce(body -> 'parts' -> 0 ->> 'content', body ->> 'content', ''), 140) as preview,
      coalesce(jsonb_array_length(body -> 'parts'), 1) as parts
    from public.scheduled_posts where user_id = ${profile.id} order by publish_at`;
  return { items: rows };
});
