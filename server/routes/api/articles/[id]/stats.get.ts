import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireArticles } from '../../../../utils/articles';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { requireNews } from '../../../../utils/ready';

// How one of the caller's own articles is doing. Totals only: a writer never sees who read, saved or bought it.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile: me } = await requireViewer(event);
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  await requireNews();
  const [row] = await sql`
    select a.title, a.published_at, a.price_usdc::float as price,
      (select count(*)::int from public.article_reads r where r.article_id = a.id) as readers,
      (select count(*)::int from public.article_reads r where r.article_id = a.id and r.finished_at is not null) as finished,
      (select count(*)::int from public.article_likes l where l.article_id = a.id) as likes,
      (select count(*)::int from public.article_saves s where s.article_id = a.id) as saves,
      (select count(*)::int from public.article_orders o where o.article_id = a.id and o.status = 'paid') as sales,
      (select coalesce(sum(o.writer_usdc), 0)::float from public.article_orders o where o.article_id = a.id and o.status = 'paid') as earned
    from public.articles a where a.id = ${id} and a.user_id = ${me.id}`;
  if (!row) throw new HTTPError('This article doesn’t exist.', { status: 404 });
  const days = await sql`
    select to_char(day, 'YYYY-MM-DD') as day, (select count(*)::int from public.article_reads r where r.article_id = ${id} and r.read_at >= day and r.read_at < day + interval '1 day') as readers
    from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') as day order by day`;
  return { ...row, days };
});
