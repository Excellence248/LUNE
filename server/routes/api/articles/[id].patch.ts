import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { articleWrite, countWords, readArticle, requireArticles, requireOwnPictures, requirePublishable, requireTick, readPrice, type ArticleText } from '../../../utils/articles';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { requireNews } from '../../../utils/ready';

// Body: { title?, subtitle?, cover_url?, body?, publish?, price? }. Changes your own article; fields you leave out stay.
// publish: true puts it up, false takes it back to a draft. Writing and publishing need a tick; taking your own
// article down never does, so a member whose tick ran out is still in charge of what they published. price (USDC, or
// null for free) needs a gold tick and a linked wallet; the database checks both.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  const id = uuidParam(getRouterParam(event, 'id'));
  await requireArticles();
  await rateLimit('articleSave', me.id);
  const input = ((await readBody<Record<string, unknown>>(event)) ?? {}) as Record<string, unknown>;
  if (input.publish !== undefined && typeof input.publish !== 'boolean') throw new HTTPError('Invalid request.', { status: 400 });
  const [current] = await sql`select title, subtitle, cover_url, body, published_at, removed_at from public.articles where id = ${id} and user_id = ${me.id}`;
  if (!current) throw new HTTPError('This article doesn’t exist.', { status: 404 });

  const onlyTakingDown = input.publish === false && ['title', 'subtitle', 'cover_url', 'body'].every(key => input[key] === undefined) && input.price === undefined;
  if (onlyTakingDown) {
    await sql`update public.articles set published_at = null where id = ${id} and user_id = ${me.id}`;
    return { ok: true, published: false };
  }

  await requireTick(me.id);
  if (current.removed_at) throw new HTTPError('An admin took this article down, so it can’t be changed. You can appeal in Settings.', { status: 403 });
  const article = readArticle(input, current as unknown as ArticleText);
  await requireOwnPictures(me.id, article);
  const wasUp = !!current.published_at;
  const up = (input.publish as boolean | undefined) ?? wasUp;
  if (up && !wasUp) await rateLimit('articlePublish', me.id);
  if (up) await requirePublishable(me.id, article);
  if (input.price !== undefined) {
    await requireNews();
    const price = readPrice(input.price);
    await articleWrite(() => sql`update public.articles set price_usdc = ${price} where id = ${id} and user_id = ${me.id} and price_usdc is distinct from ${price}::numeric`);
  }
  const rows = await articleWrite(() => sql`
    update public.articles set title = ${article.title}, subtitle = ${article.subtitle}, cover_url = ${article.cover_url}, body = ${article.body},
      words = ${countWords(article.body)}, published_at = case when ${up} then coalesce(published_at, now()) else null end
    where id = ${id} and user_id = ${me.id} and removed_at is null returning id`);
  if (!rows.length) throw new HTTPError('This article doesn’t exist.', { status: 404 });
  return { ok: true, published: up };
});
