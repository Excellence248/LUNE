import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { requireExtras } from '../../../utils/extras';

// Deletes one of the caller's stories before its 24 hours are up.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('delete', profile.id);
  await requireExtras('Stories');
  const id = uuidParam(getRouterParam(event, 'id'));
  const rows = await sql`delete from public.stories where id = ${id} and user_id = ${profile.id} returning id`;
  if (!rows.length) throw new HTTPError('That story is already gone.', { status: 404 });
  return { ok: true };
});
