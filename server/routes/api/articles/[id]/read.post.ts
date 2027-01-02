import { defineHandler } from 'nitro';
import { getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { getViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { newsReady } from '../../../../utils/ready';

// Body: { finished? }. The caller opened an article, or reached its end. Each member counts once and only members count,
// so numbers can't be pumped up; the writer's own visits and the preview of a paid article don't count.
export default defineHandler(async (event) => {
  const me = (await getViewer(event))?.profile.id;
  if (!me || !(await newsReady())) return { ok: true };
  const id = uuidParam(getRouterParam(event, 'id'));
  await rateLimit('views', me);
  const finished = ((await readBody<{ finished?: unknown }>(event)) as { finished?: unknown } | undefined)?.finished === true;
  await sql`
    insert into public.article_reads (article_id, user_id, finished_at)
    select a.id, ${me}, case when ${finished} then now() end from public.articles a
    where a.id = ${id} and a.user_id <> ${me} and a.published_at is not null and a.removed_at is null and (a.price_usdc is null or public.bought_article(a.id, ${me}))
    on conflict (article_id, user_id) do update set finished_at = coalesce(article_reads.finished_at, excluded.finished_at)`;
  return { ok: true };
});
