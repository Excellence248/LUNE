import { HTTPError, type H3Event } from 'nitro/h3';
import { getViewer } from './auth';
import { sql } from './db';

/** True once migration 20261206_subscriptions.sql is applied (looked up at most once a minute until it is). */
let cached: { at: number; ready: boolean } | null = null;
export const subscriptionsReady = async () => {
  if (cached && Date.now() - cached.at < (cached.ready ? 3600_000 : 60_000)) return cached.ready;
  const [row] = await sql`select to_regclass('public.creator_plans') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

/** Who is asking, or null for a guest (or if the sign-in service can't be reached). */
export const viewerIdOf = async (event: H3Event) => (await getViewer(event).catch(() => null))?.profile.id ?? null;

/**
 * One post as `viewer` may see it. Once subscriptions exist this is post_json_v, which shows a subscribers-only post
 * in full only to its author and current subscribers; before that it is the plain post_json. `nextParam` is the
 * number of the query parameter the viewer's ID should take; push `params` onto the query's parameter list.
 */
export const postJson = async (viewer: string | null, nextParam: number) =>
  (await subscriptionsReady())
    ? { expr: `public.post_json_v(po, $${nextParam}::uuid)`, params: [viewer] as unknown[] }
    : { expr: 'public.post_json(po)', params: [] as unknown[] };

/** SQL that is true for a subscribers-only post `alias` (and plain false before the feature exists). */
export const lockedSql = async (alias = 'po') => ((await subscriptionsReady()) ? `${alias}.subscribers_only` : 'false');

/** Refuses with 403 when the post is subscribers-only and `viewer` is neither its author nor a current subscriber. */
export const requireCanView = async (postId: string, viewer: string | null) => {
  if (!(await subscriptionsReady())) return;
  const [row] = await sql`select public.can_view_post(${postId}, ${viewer}::uuid) as ok`;
  if (row && row.ok === false) throw new HTTPError('This post is for subscribers only.', { status: 403 });
};

/** Refuses with 403 when the post is subscribers-only at all (it can't be reposted or quoted). */
export const refuseIfSubscribersOnly = async (postId: string, what: string) => {
  if (!(await subscriptionsReady())) return;
  const [row] = await sql`select subscribers_only as locked from public.posts where id = ${postId}`;
  if (row?.locked) throw new HTTPError(`Subscribers-only posts can’t be ${what}.`, { status: 403 });
};
