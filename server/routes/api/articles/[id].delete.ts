import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireArticles } from '../../../utils/articles';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { newsReady } from '../../../utils/ready';

// Deletes one of the caller's own articles for good. Needs no tick.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.delete_own');
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  await rateLimit('delete', me.id);
  if (await newsReady()) {
    const [sold] = await sql`select 1 from public.article_orders where article_id = ${id} and writer_id = ${me.id} and status = 'paid' limit 1`;
    if (sold) throw new HTTPError('People paid to read this article, so it can’t be deleted. You can take it back to your drafts: only those who bought it will still see it.', { status: 409 });
  }
  const [row] = await sql`delete from public.articles where id = ${id} and user_id = ${me.id} returning id`;
  if (!row) throw new HTTPError('This article doesn’t exist.', { status: 404 });
  return { ok: true };
});
