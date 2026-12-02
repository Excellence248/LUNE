import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { requireExtras } from '../../../../utils/extras';
import { rateLimit } from '../../../../utils/limits';

// Body: { active?: boolean }. Stars (saves) a message in one of the caller's chats, or unstars it;
// omitted, it toggles. Only the caller sees their stars.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('chatAction', profile.id);
  await requireExtras('Starring messages');
  const id = uuidParam(getRouterParam(event, 'id'));
  const { active: wanted } = ((await readBody<{ active?: unknown }>(event)) ?? {}) as { active?: unknown };
  const [found] = await sql`
    select exists (select 1 from public.message_stars s where s.message_id = d.id and s.user_id = ${profile.id}) as starred
    from public.direct_messages d join public.conversations c on c.id = d.conversation_id
    where d.id = ${id} and (c.member_a = ${profile.id} or c.member_b = ${profile.id}) and d.deleted_at is null`;
  if (!found) throw new HTTPError('That message no longer exists.', { status: 404 });
  const active = typeof wanted === 'boolean' ? wanted : !found.starred;
  if (active) await sql`insert into public.message_stars (user_id, message_id) values (${profile.id}, ${id}) on conflict do nothing`;
  else await sql`delete from public.message_stars where user_id = ${profile.id} and message_id = ${id}`;
  return { active };
});
