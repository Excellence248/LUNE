import { defineHandler } from 'nitro';
import { readBody } from 'nitro/h3';
import { getViewer } from '../../../utils/auth';
import { isUuid } from '../../../utils/calls';
import { sql } from '../../../utils/db';
import { extrasReady } from '../../../utils/extras';
import { rateLimit } from '../../../utils/limits';
import { newsReady } from '../../../utils/ready';

// Body: { ids: [postId, …] } (up to 50): posts that were on the caller's screen. Each counts one view.
// Only signed-in members count (so views can't be inflated anonymously), never on their own posts; the
// app sends each post once per visit.
export default defineHandler(async (event) => {
  const viewer = await getViewer(event);
  if (!viewer || !(await extrasReady())) return { counted: 0 };
  await rateLimit('views', viewer.profile.id);
  const { ids } = ((await readBody<{ ids?: unknown }>(event)) ?? {}) as { ids?: unknown };
  const list = Array.isArray(ids) ? [...new Set(ids.filter(isUuid))].slice(0, 50) : [];
  if (!list.length) return { counted: 0 };
  const rows = await sql`
    insert into public.post_views (post_id, views)
    select id, 1 from public.posts where id = any(${list}::uuid[]) and user_id <> ${viewer.profile.id}
    on conflict (post_id) do update set views = public.post_views.views + 1
    returning post_id`;
  // Only for the caller's own For you feed, which puts posts they have seen further down. Forgotten after 30 days.
  if (await newsReady()) {
    await sql`insert into public.post_seen (user_id, post_id) select ${viewer.profile.id}, id from public.posts where id = any(${list}::uuid[]) on conflict do nothing`;
    if (Math.random() < 0.01) await sql`delete from public.post_seen where seen_at < now() - interval '30 days'`;
  }
  return { counted: rows.length };
});
