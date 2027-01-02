import { HTTPError } from 'nitro/h3';
import { sql } from './db';
import { enforceCivility } from './moderation';

/*
 * Articles: long-form writing for members with a blue or gold tick. The database checks the tick on every write
 * (guard_article in 20270101_articles.sql); the checks here only give a clearer answer sooner.
 */
export const TITLE_MAX = 150;
export const SUBTITLE_MAX = 300;
export const BODY_MAX = 60_000;
export const MAX_DRAFTS = 50;
export const ARTICLES_PAGE = 12;

let cached: { at: number; ready: boolean } | null = null;
/** True once migration 20270101_articles.sql is applied. */
export const articlesReady = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 30_000)) return cached.ready;
  const [row] = await sql`select to_regclass('public.articles') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

export const requireArticles = async () => {
  if (!(await articlesReady())) throw new HTTPError('Articles aren’t available yet. Please try again soon.', { status: 503 });
};

/** The part of a paid article anyone can read: its opening, cut at the end of a paragraph or word. */
export const previewOf = (body: string) => {
  const start = body.slice(0, 700);
  const cut = Math.max(start.lastIndexOf('\n\n'), 0);
  return body.length <= 700 ? start.slice(0, Math.floor(body.length / 2)).replace(/\S*$/, '') : cut > 250 ? start.slice(0, cut) : start.replace(/\S*$/, '');
};

/** Who may read an article now: its writer always; anyone while it is up; a buyer also after it went back to a draft. */
export const openTo = (buyers: boolean) => `(a.user_id = $2::uuid or (a.removed_at is null
  and (a.published_at is not null ${buyers ? 'or public.bought_article(a.id, $2::uuid)' : ''})
  and ($2::uuid is null or not public.is_blocked_between(a.user_id, $2::uuid) ${buyers ? 'or public.bought_article(a.id, $2::uuid)' : ''})))`;

/** A price in USDC from a request: null for free. */
export const readPrice = (value: unknown): number | null => {
  if (value === null) return null;
  const price = Math.round(Number(value) * 100) / 100;
  if (typeof value !== 'number' || !Number.isFinite(price) || price < 1 || price > 100) throw new HTTPError('Choose a price from $1 to $100.', { status: 400 });
  return price;
};

export const hasTick = async (profileId: string) => {
  const [row] = await sql`select public.has_tick(${profileId}) as ok`;
  return !!row?.ok;
};

export const requireTick = async (profileId: string) => {
  if (!(await hasTick(profileId))) throw new HTTPError('Articles are for members with a blue or gold tick.', { status: 403 });
};

const MEDIA = /^\/api\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const MEDIA_IN_TEXT = /\/api\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/g;

export interface ArticleText { title: string; subtitle: string; cover_url: string | null; body: string }

/** Every picture an article points at: its cover and the ones in its text. */
export const mediaIn = (article: Pick<ArticleText, 'cover_url' | 'body'>) => [...new Set([
  ...(article.cover_url ? [MEDIA.exec(article.cover_url)?.[1] ?? ''] : []),
  ...[...article.body.matchAll(MEDIA_IN_TEXT)].map(match => match[1]),
])].filter(Boolean);

/** Words a reader sees: picture and link addresses and Markdown marks don't count. */
export const countWords = (body: string) =>
  (body.replace(/!\[[^\]\n]{0,300}\]\([^)\n]{0,200}\)?/g, ' ').replace(/\[([^\]\n]{0,300})\]\([^)\n]{0,1700}\)/g, '$1').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;

/** The fields in `input` that were sent, checked; anything else keeps its value from `current`. */
export const readArticle = (input: Record<string, unknown>, current: ArticleText): ArticleText => {
  const text = (key: 'title' | 'subtitle' | 'body', max: number, name: string) => {
    if (input[key] === undefined) return current[key];
    if (typeof input[key] !== 'string') throw new HTTPError('Invalid article.', { status: 400 });
    // Control characters have no place in writing, and Postgres refuses NUL outright.
    // eslint-disable-next-line no-control-regex
    let value = (input[key] as string).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    if (key !== 'body') value = value.replace(/\s+/g, ' ').trim();
    if ([...value].length > max) throw new HTTPError(`${name} can be up to ${max.toLocaleString('en')} characters.`, { status: 400 });
    return value;
  };
  let cover = current.cover_url;
  if (input.cover_url !== undefined) {
    if (input.cover_url !== null && (typeof input.cover_url !== 'string' || !MEDIA.test(input.cover_url))) throw new HTTPError('Upload your cover again, then retry.', { status: 400 });
    cover = input.cover_url as string | null;
  }
  return { title: text('title', TITLE_MAX, 'The title'), subtitle: text('subtitle', SUBTITLE_MAX, 'The subtitle'), body: text('body', BODY_MAX, 'An article'), cover_url: cover };
};

/** Every picture must be the writer's own upload. */
export const requireOwnPictures = async (profileId: string, article: ArticleText) => {
  const ids = mediaIn(article);
  if (!ids.length) return;
  const owned = await sql`select id from public.media where id = any(${ids}::uuid[]) and owner_id = ${profileId} and content_type like 'image/%'`;
  if (owned.length !== ids.length) throw new HTTPError('One of the pictures isn’t yours or is gone. Add it again, then retry.', { status: 400 });
};

/** What an article needs before anyone else can see it. */
export const requirePublishable = async (profileId: string, article: ArticleText) => {
  if (!article.title) throw new HTTPError('Give your article a title first.', { status: 400 });
  if (countWords(article.body) < 20) throw new HTTPError('Write at least 20 words before publishing.', { status: 400 });
  await enforceCivility(profileId, 'article', `${article.title}\n${article.subtitle}\n${article.body}`);
};

/** Runs a write, turning the database's own refusals into answers. */
export const articleWrite = async <T>(write: () => Promise<T>) => {
  try {
    return await write();
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (code === '42501') throw new HTTPError(message ?? 'Not allowed', { status: 403 });
    if (code === '23514') throw new HTTPError('That article is too long or has something that isn’t allowed.', { status: 400 });
    throw error;
  }
};
