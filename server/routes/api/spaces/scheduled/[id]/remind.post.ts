import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer } from '../../../../../utils/auth';
import { sql } from '../../../../../utils/db';
import { rateLimit } from '../../../../../utils/limits';
import { requireSpaces, spaceParam } from '../../../../../utils/spaces';

// Body: { on: boolean }. Asks to be told when a planned space starts, or takes that back.
export default defineHandler(async (event) => {
  const space = spaceParam(event);
  const { profile } = await requireAdultViewer(event);
  await requireSpaces();
  await rateLimit('spaceRemind', profile.id);
  const { on } = ((await readBody<{ on?: unknown }>(event)) ?? {}) as { on?: unknown };
  if (typeof on !== 'boolean') throw new HTTPError('Invalid request.', { status: 400 });
  if (!on) {
    await sql`delete from public.space_reminders where space_id = ${space} and member_id = ${profile.id}`;
    return { reminded: false };
  }
  const [open] = await sql`
    select 1 as ok from public.spaces_scheduled s where s.space_id = ${space} and s.started_at is null and not public.is_blocked_between(s.host_id, ${profile.id})`;
  if (!open) throw new HTTPError('That planned space doesn’t exist.', { status: 404 });
  await sql`insert into public.space_reminders (space_id, member_id) values (${space}, ${profile.id}) on conflict do nothing`;
  return { reminded: true };
});
