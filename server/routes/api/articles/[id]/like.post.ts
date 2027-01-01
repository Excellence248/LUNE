import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireArticles } from '../../../../utils/articles';
import { requirePermission } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';

// Body: { liked: true | false } → { liked, likes }. Any member can like a published article.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.react');
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  await rateLimit('react', me.id);
  const { liked } = ((await readBody<{ liked?: unknown }>(event)) ?? {}) as { liked?: unknown };
  if (typeof liked !== 'boolean') throw new HTTPError('Invalid request.', { status: 400 });
  if (liked) {
    const [open] = await sql`
      select 1 as ok from public.articles a
      where a.id = ${id} and a.published_at is not null and a.removed_at is null and not public.is_blocked_between(a.user_id, ${me.id})`;
    if (!open) throw new HTTPError('This article doesn’t exist or was taken down.', { status: 404 });
    await sql`insert into public.article_likes (article_id, user_id) values (${id}, ${me.id}) on conflict do nothing`;
  } else {
    await sql`delete from public.article_likes where article_id = ${id} and user_id = ${me.id}`;
  }
  const [{ likes }] = await sql`select count(*)::int as likes from public.article_likes where article_id = ${id}`;
  return { liked, likes };
});
