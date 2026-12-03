import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { isUuid } from '../../../utils/calls';
import { sql } from '../../../utils/db';
import { groupError, requireGroups } from '../../../utils/groups';
import { rateLimit } from '../../../utils/limits';
import { enforceCivility } from '../../../utils/moderation';

// Body: { name, members: [profile IDs] } → { id }. Creates a group with the caller as admin. The database checks
// that everyone chosen is someone you follow or who follows you, and not blocked either way.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await requireGroups();
  await rateLimit('groupCreate', me.id);
  const { name, members } = ((await readBody<{ name?: unknown; members?: unknown }>(event)) ?? {}) as { name?: unknown; members?: unknown };
  const title = typeof name === 'string' ? name.trim() : '';
  if (!title || title.length > 50) throw new HTTPError('Give the group a name of up to 50 characters.', { status: 400 });
  if (!Array.isArray(members) || members.length > 60 || !members.every(isUuid)) throw new HTTPError('Choose who to add.', { status: 400 });
  await enforceCivility(me.id, 'message', title);
  try {
    const [row] = await sql`select public.create_group(${me.id}, ${title}, ${members as string[]}::uuid[]) as id`;
    return { id: row.id as string };
  } catch (error) { return groupError(error); }
});
