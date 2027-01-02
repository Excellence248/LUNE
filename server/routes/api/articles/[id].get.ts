import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { openTo, previewOf, requireArticles } from '../../../utils/articles';
import { getViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { newsReady } from '../../../utils/ready';

// One article in full. A draft, or one an admin took down, is only ever shown to its writer; everyone else gets the
// same "not found" as for an article that never existed.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  const me = (await getViewer(event))?.profile.id ?? null;
  const news = await newsReady();
  const [row] = await sql.query(
    `select a.id, a.user_id, a.title, a.subtitle, a.cover_url, a.body, a.words, a.updated_at, a.published_at, a.edited_at, a.removed_at,
      public.author_json(p) as author,
      (select count(*)::int from public.article_likes l where l.article_id = a.id) as likes,
      exists (select 1 from public.article_likes l where l.article_id = a.id and l.user_id = $2::uuid) as liked
      ${news ? `, a.price_usdc::float as price, public.bought_article(a.id, $2::uuid) as bought,
        exists (select 1 from public.article_saves s where s.article_id = a.id and s.user_id = $2::uuid) as saved` : ''}
    from public.articles a join public.profiles p on p.id = a.user_id
    where a.id = $1 and ${openTo(news)}`, [id, me]);
  if (!row) throw new HTTPError('This article doesn’t exist or was taken down.', { status: 404 });
  // The rest of a paid article never leaves the server until it is paid for.
  if (row.price && !row.bought && row.user_id !== me) return { ...row, body: previewOf(row.body as string), locked: true };
  return row;
});
