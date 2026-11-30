import { createHash } from 'node:crypto';
import { getQuery, type H3Event } from 'nitro/h3';

/**
 * A post for a list (feed, community, search): the reply count and only the newest reply (for the
 * preview), instead of every reply. The full list is fetched when someone opens the replies.
 */
export const LEAN_POST = `(p - 'replies') || jsonb_build_object(
  'reply_count', jsonb_array_length(coalesce(p -> 'replies', '[]'::jsonb)),
  'replies', case when jsonb_array_length(coalesce(p -> 'replies', '[]'::jsonb)) > 0 then jsonb_build_array(p -> 'replies' -> -1) else '[]'::jsonb end)`;

/**
 * For data the app polls: a short fingerprint of the answer. If the app already has this exact answer
 * (it sends ?v=<fingerprint>), reply with just { unchanged: true } and save the phone the download.
 */
export const unlessUnchanged = <T extends object>(event: H3Event, body: T) => {
  const v = createHash('sha1').update(JSON.stringify(body)).digest('base64url').slice(0, 16);
  if (getQuery(event).v === v) return { unchanged: true as const, v };
  return { ...body, v };
};
