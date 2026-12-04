import { defineHandler } from 'nitro';
import { requireViewer } from '../../../utils/auth';
import { bellsReady } from '../../../utils/bells';
import { sql } from '../../../utils/db';

// The bells you have rung: [{ target_id, posts, stories, live }]. `available` is false until the feature is set up.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  if (!(await bellsReady())) return { available: false, items: [] };
  const items = await sql`select target_id, posts, stories, live from public.profile_bells where follower_id = ${profile.id}`;
  return { available: true, items };
});
