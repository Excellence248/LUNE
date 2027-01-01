import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireArticles } from '../../../utils/articles';
import { getViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';

// One article in full. A draft, or one an admin took down, is only ever shown to its writer; everyone else gets the
// same "not found" as for an article that never existed.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  const me = (await getViewer(event))?.profile.id ?? null;
  const [row] = await sql`
    select a.id, a.user_id, a.title, a.subtitle, a.cover_url, a.body, a.words, a.updated_at, a.published_at, a.edited_at, a.removed_at,
      public.author_json(p) as author,
      (select count(*)::int from public.article_likes l where l.article_id = a.id) as likes,
      exists (select 1 from public.article_likes l where l.article_id = a.id and l.user_id = ${me}) as liked
    from public.articles a join public.profiles p on p.id = a.user_id
    where a.id = ${id} and (a.user_id = ${me} or (a.published_at is not null and a.removed_at is null
      and (${me}::uuid is null or not public.is_blocked_between(a.user_id, ${me}))))`;
  if (!row) throw new HTTPError('This article doesn’t exist or was taken down.', { status: 404 });
  return row;
});
