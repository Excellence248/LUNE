import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { groupError, requireGroups } from '../../../utils/groups';
import { rateLimit } from '../../../utils/limits';
import { enforceCivility } from '../../../utils/moderation';

// Body: { name } → renames the group (admins only).
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await requireGroups();
  await rateLimit('communityAction', me.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const { name } = ((await readBody<{ name?: unknown }>(event)) ?? {}) as { name?: unknown };
  const title = typeof name === 'string' ? name.trim() : '';
  if (!title || title.length > 50) throw new HTTPError('Give the group a name of up to 50 characters.', { status: 400 });
  await enforceCivility(me.id, 'message', title);
  try {
    await sql`select public.rename_group(${me.id}, ${id}, ${title})`;
    return { name: title };
  } catch (error) { return groupError(error); }
});
