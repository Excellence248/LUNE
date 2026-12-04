import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requirePermission } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { groupError, groupReactionsReady, requireGroups } from '../../../../utils/groups';
import { rateLimit } from '../../../../utils/limits';
import { REACTIONS } from '../../message/[id]/react.post';

// Body: { emoji } to react (one per member, a new one replaces the old) or { emoji: null } to remove yours.
// Tapping the same emoji again also removes it. Returns the message's reactions. Members only.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await rateLimit('react', me.id);
  await requireGroups();
  const id = uuidParam(getRouterParam(event, 'id'));
  const { emoji } = ((await readBody<{ emoji?: unknown }>(event)) ?? {}) as { emoji?: unknown };
  if (emoji !== null && (typeof emoji !== 'string' || !REACTIONS.includes(emoji))) throw new HTTPError('Choose one of the offered reactions.', { status: 400 });
  if (!(await groupReactionsReady())) throw new HTTPError('Reactions in groups aren’t available yet. Please try again soon.', { status: 503 });

  // 404 for anyone outside the group, so messages can't be probed.
  const [message] = await sql`
    select m.id from public.group_messages m
    join public.group_members gm on gm.group_id = m.group_id and gm.user_id = ${me.id}
    where m.id = ${id}`;
  if (!message) throw new HTTPError('Message not found', { status: 404 });

  try {
    const [existing] = await sql`select emoji from public.group_message_reactions where message_id = ${id} and user_id = ${me.id}`;
    if (emoji === null || existing?.emoji === emoji) {
      await sql`delete from public.group_message_reactions where message_id = ${id} and user_id = ${me.id}`;
    } else {
      await sql`
        insert into public.group_message_reactions (message_id, user_id, emoji) values (${id}, ${me.id}, ${emoji})
        on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now()`;
    }
  } catch (error) {
    groupError(error);
  }
  const reactions = await sql`select emoji, user_id from public.group_message_reactions where message_id = ${id} order by created_at`;
  return { reactions };
});
