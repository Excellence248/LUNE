import { sql } from './db';

/** True once migration 20261213_appeals.sql is applied (looked up at most once a minute). */
let cached: { at: number; ready: boolean } | null = null;
export const appealsReady = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 60_000)) return cached.ready;
  const [row] = await sql`select to_regclass('public.appeals') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

/** The admin actions a member may appeal, and how long they have. */
export const APPEALABLE = ['remove_post', 'remove_reply', 'remove_story', 'remove_message', 'remove_article', 'suspend'] as const;
export const APPEAL_DAYS = 30;
