import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { requireGroups } from '../../../utils/groups';
import { rateLimit } from '../../../utils/limits';

// Deletes one of your own messages. It stays in the thread as "This message was deleted" and its text and
// picture are no longer sent to anyone.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await requireGroups();
  await rateLimit('react', profile.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const rows = await sql`
    update public.group_messages set deleted_at = now()
    where id = ${id} and sender_id = ${profile.id} and kind <> 'system' and deleted_at is null returning id`;
  if (!rows.length) throw new HTTPError('You can only delete your own messages.', { status: 404 });
  return { ok: true };
});
