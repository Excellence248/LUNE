import { defineHandler } from 'nitro';
import { HTTPError } from 'nitro/h3';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { requireSpaces, spaceParam } from '../../../../utils/spaces';

// Cancels one of your own planned spaces.
export default defineHandler(async (event) => {
  const space = spaceParam(event);
  const { profile } = await requireViewer(event);
  await requireSpaces();
  await rateLimit('delete', profile.id);
  const [row] = await sql`delete from public.spaces_scheduled where space_id = ${space} and host_id = ${profile.id} and started_at is null returning space_id`;
  if (!row) throw new HTTPError('That planned space doesn’t exist.', { status: 404 });
  return { ok: true };
});
