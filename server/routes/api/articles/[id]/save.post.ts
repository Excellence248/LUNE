import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { openTo, requireArticles } from '../../../../utils/articles';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { requireNews } from '../../../../utils/ready';

// Body: { saved }. Puts an article on the caller's private reading list, or takes it off.
export default defineHandler(async (event) => {
  const { profile: me } = await requireViewer(event);
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  await requireNews();
  await rateLimit('react', me.id);
  const { saved } = ((await readBody<{ saved?: unknown }>(event)) ?? {}) as { saved?: unknown };
  if (typeof saved !== 'boolean') throw new HTTPError('Invalid request.', { status: 400 });
  if (!saved) await sql`delete from public.article_saves where user_id = ${me.id} and article_id = ${id}`;
  else {
    const [open] = await sql.query(`select 1 as ok from public.articles a where a.id = $1 and ${openTo(true)}`, [id, me.id]);
    if (!open) throw new HTTPError('This article doesn’t exist or was taken down.', { status: 404 });
    await sql`insert into public.article_saves (user_id, article_id) values (${me.id}, ${id}) on conflict do nothing`;
  }
  return { saved };
});
