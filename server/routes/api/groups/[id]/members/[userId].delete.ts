import { defineHandler } from 'nitro';
import { getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../../utils/admin';
import { requireViewer } from '../../../../../utils/auth';
import { sql } from '../../../../../utils/db';
import { groupError, requireGroups } from '../../../../../utils/groups';
import { rateLimit } from '../../../../../utils/limits';

// Leaves the group (when :userId is you) or, for an admin, removes that member. A group with nobody left is
// deleted, and if the last admin leaves, the longest-standing member takes over. Leaving is always allowed,
// even for a suspended member.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await requireGroups();
  await rateLimit('communityAction', profile.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const target = uuidParam(getRouterParam(event, 'userId'));
  try {
    await sql`select public.remove_group_member(${profile.id}, ${id}, ${target})`;
    return { ok: true };
  } catch (error) { return groupError(error); }
});
