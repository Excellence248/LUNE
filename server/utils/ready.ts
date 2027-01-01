import { HTTPError } from 'nitro/h3';
import { sql } from './db';

let cached: { at: number; ready: boolean } | null = null;
/** True once migration 20270103_security_feed_recordings.sql is applied. */
export const newsReady = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 30_000)) return cached.ready;
  const [row] = await sql`select to_regclass('public.article_orders') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

export const requireNews = async () => {
  if (!(await newsReady())) throw new HTTPError('That isn’t available yet. Please try again soon.', { status: 503 });
};
