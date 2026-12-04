import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';

const TOKEN = /^[A-Za-z0-9_:-]{32,4096}$/;

// Body: { token, platform?: 'android' | 'ios' }. The Lune phone app registers its Firebase token for the
// signed-in member. A phone moves to whoever signed in on it last.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('profile', profile.id);
  const { token, platform } = ((await readBody<{ token?: unknown; platform?: unknown }>(event)) ?? {}) as { token?: unknown; platform?: unknown };
  if (typeof token !== 'string' || !TOKEN.test(token)) throw new HTTPError('Invalid device token.', { status: 400 });
  const kind = platform === 'ios' ? 'ios' : 'android';
  try {
    await sql`
      insert into public.device_tokens (token, user_id, platform) values (${token}, ${profile.id}, ${kind})
      on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now()`;
  } catch {
    throw new HTTPError('Phone notifications aren’t available yet. Please try again soon.', { status: 503 });
  }
  return { ok: true };
});
