import { HTTPError } from 'nitro/h3';
import { sql } from './db';

let cached: { at: number; ready: boolean } | null = null;

/**
 * Whether the social extras migration has run (reactions, view counts, scheduled posts, presence and
 * typing, message edit/star/forward, chat pin/mute/archive, stories). Remembered for 30 seconds.
 */
export const extrasReady = async () => {
  if (cached && Date.now() - cached.at < 30_000) return cached.ready;
  const [row] = await sql`select to_regclass('public.stories') is not null as ready`;
  cached = { at: Date.now(), ready: !!row?.ready };
  return cached.ready;
};

/** A feature that needs the migration answers 503 with a clear message until it has run. */
export const requireExtras = async (what: string) => {
  if (!(await extrasReady())) throw new HTTPError(`${what} isn’t available yet. Please try again soon.`, { status: 503 });
};

export const POST_REACTIONS = ['like', 'love', 'haha', 'wow', 'sad', 'angry'] as const;
export type PostReaction = (typeof POST_REACTIONS)[number];

/** When a member last had Lune open, and whether they are typing to the viewer. Null before the migration. */
export const presenceOf = async (viewerId: string, peerId: string) => {
  if (!(await extrasReady())) return null;
  const rows = await sql`select user_id, last_seen_at, typing_to, typing_until, hide_last_seen from public.presence where user_id in (${viewerId}, ${peerId})`;
  const mine = rows.find(row => row.user_id === viewerId);
  const theirs = rows.find(row => row.user_id === peerId);
  const typing = !!theirs && theirs.typing_to === viewerId && !!theirs.typing_until && new Date(theirs.typing_until as string).getTime() > Date.now();
  // Like WhatsApp: hiding your own last seen also hides everyone else's from you.
  const seen = !theirs || theirs.hide_last_seen || mine?.hide_last_seen ? null : new Date(theirs.last_seen_at as string);
  const online = !!seen && Date.now() - seen.getTime() < 75_000;
  return { typing, online, last_seen_at: seen && !online ? seen.toISOString() : null };
};

/** Records that a member has Lune open (sent by the app about every 30 seconds while it is on screen). */
export const touchPresence = async (userId: string) => {
  if (!(await extrasReady())) return;
  await sql`insert into public.presence (user_id) values (${userId}) on conflict (user_id) do update set last_seen_at = now()`.catch(() => undefined);
};
