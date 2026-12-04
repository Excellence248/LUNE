import { defineHandler } from 'nitro';
import { readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';

// Body: { token }. Stops notifications to this phone (the app calls it when you sign out or turn them off).
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  const { token } = ((await readBody<{ token?: unknown }>(event)) ?? {}) as { token?: unknown };
  if (typeof token === 'string') await sql`delete from public.device_tokens where token = ${token} and user_id = ${profile.id}`.catch(() => undefined);
  return { ok: true };
});
