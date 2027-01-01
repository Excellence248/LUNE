import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { MAX_DRAFTS, articleWrite, countWords, readArticle, requireArticles, requireOwnPictures, requireTick } from '../../../utils/articles';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';

// Body: { title?, subtitle?, cover_url?, body? }. Starts a draft only its writer can see → { id }. Needs a tick.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  await requireArticles();
  await requireTick(me.id);
  await rateLimit('articleSave', me.id);
  const input = ((await readBody<Record<string, unknown>>(event)) ?? {}) as Record<string, unknown>;
  const article = readArticle(input, { title: '', subtitle: '', cover_url: null, body: '' });
  await requireOwnPictures(me.id, article);
  const [{ drafts }] = await sql`select count(*)::int as drafts from public.articles where user_id = ${me.id} and published_at is null`;
  if ((drafts as number) >= MAX_DRAFTS) throw new HTTPError(`You can have up to ${MAX_DRAFTS} drafts. Publish or delete one first.`, { status: 400 });
  const [row] = await articleWrite(() => sql`
    insert into public.articles (user_id, title, subtitle, cover_url, body, words)
    values (${me.id}, ${article.title}, ${article.subtitle}, ${article.cover_url}, ${article.body}, ${countWords(article.body)}) returning id`);
  return { id: row.id as string };
});
