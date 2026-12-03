import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { requirePermission } from '../../../utils/auth';
import { isUuid } from '../../../utils/calls';
import { sql } from '../../../utils/db';
import { groupError, loadGroupMessage, membershipOf, notifyGroup, requireGroups } from '../../../utils/groups';
import { rateLimit } from '../../../utils/limits';
import { enforceCivility } from '../../../utils/moderation';

// Body: { content, reply_to? } → the new message. Only members can send; a suspended member can't.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await requireGroups();
  await rateLimit('message', me.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const { content, reply_to } = ((await readBody<{ content?: unknown; reply_to?: unknown }>(event)) ?? {}) as { content?: unknown; reply_to?: unknown };
  const text = typeof content === 'string' ? content.trim() : '';
  if (!text || text.length > 2000) throw new HTTPError('Messages must contain 1–2,000 characters.', { status: 400 });
  if (reply_to != null && !isUuid(reply_to)) throw new HTTPError('Invalid reply.', { status: 400 });
  const group = await membershipOf(id, me.id);
  const replyTo = (reply_to as string | null | undefined) ?? null;
  if (replyTo) {
    const [found] = await sql`select 1 from public.group_messages where id = ${replyTo} and group_id = ${id}`;
    if (!found) throw new HTTPError('The message you are replying to no longer exists.', { status: 404 });
  }
  await enforceCivility(me.id, 'message', text);
  try {
    const [sent] = await sql`
      with ins as (
        insert into public.group_messages (group_id, sender_id, content, reply_to_id) values (${id}, ${me.id}, ${text}, ${replyTo}) returning id, created_at
      ), bump as (
        update public.group_chats set last_message_at = (select created_at from ins) where id = ${id} returning id
      )
      select id from ins`;
    await notifyGroup(me.id, id, group.name, text);
    return await loadGroupMessage(sent.id as string);
  } catch (error) { return groupError(error); }
});
