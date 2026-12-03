import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requirePermission } from '../../../../utils/auth';
import { isUuid } from '../../../../utils/calls';
import { sql } from '../../../../utils/db';
import { groupError, requireGroups } from '../../../../utils/groups';
import { rateLimit } from '../../../../utils/limits';

// Body: { members: [profile IDs] } → { added }. Admins add people they follow or who follow them (the database
// checks that, and blocks, and the limit of 50 people).
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await requireGroups();
  await rateLimit('communityAction', me.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const { members } = ((await readBody<{ members?: unknown }>(event)) ?? {}) as { members?: unknown };
  if (!Array.isArray(members) || !members.length || members.length > 60 || !members.every(isUuid)) throw new HTTPError('Choose who to add.', { status: 400 });
  try {
    const [row] = await sql`select public.add_group_members(${me.id}, ${id}, ${members as string[]}::uuid[]) as added`;
    return { added: row.added as number };
  } catch (error) { return groupError(error); }
});
