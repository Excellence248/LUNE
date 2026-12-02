import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { requireExtras } from '../../../utils/extras';
import { rateLimit } from '../../../utils/limits';

// Body: { hide_last_seen: boolean }. Hidden, nobody sees when you are online or were last seen, and
// (like WhatsApp) you don't see theirs either.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('profile', profile.id);
  await requireExtras('Privacy settings');
  const { hide_last_seen } = ((await readBody<{ hide_last_seen?: unknown }>(event)) ?? {}) as { hide_last_seen?: unknown };
  if (typeof hide_last_seen !== 'boolean') throw new HTTPError('Send { hide_last_seen: true | false }', { status: 400 });
  await sql`insert into public.presence (user_id, hide_last_seen) values (${profile.id}, ${hide_last_seen}) on conflict (user_id) do update set hide_last_seen = excluded.hide_last_seen`;
  return { hide_last_seen };
});
