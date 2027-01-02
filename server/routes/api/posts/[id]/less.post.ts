import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { requireNews } from '../../../../utils/ready';

// Body: { on }. "Show less like this": the post leaves the caller's For you feed, and its author and hashtags count for less.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireNews();
  await rateLimit('react', profile.id);
  const { on } = ((await readBody<{ on?: unknown }>(event)) ?? {}) as { on?: unknown };
  if (typeof on !== 'boolean') throw new HTTPError('Invalid request.', { status: 400 });
  if (on) await sql`insert into public.feed_less (user_id, post_id) select ${profile.id}, id from public.posts where id = ${id} on conflict do nothing`;
  else await sql`delete from public.feed_less where user_id = ${profile.id} and post_id = ${id}`;
  return { on };
});
