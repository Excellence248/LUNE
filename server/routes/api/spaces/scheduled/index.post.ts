import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { enforceCivility } from '../../../../utils/moderation';
import { requireSpaces, spaceTitle, spaceTopic } from '../../../../utils/spaces';

const MAX_PLANNED = 10;

// Body: { title, topic?, starts_at } (an ISO time 5 minutes to 30 days ahead). Plans a space → { id }.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  await requireSpaces();
  await rateLimit('spaceSchedule', me.id);
  const body = ((await readBody<{ title?: unknown; topic?: unknown; starts_at?: unknown }>(event)) ?? {});
  const title = spaceTitle(body.title);
  if (!title) throw new HTTPError('Give your space a title first.', { status: 400 });
  const at = typeof body.starts_at === 'string' ? new Date(body.starts_at) : null;
  if (!at || Number.isNaN(at.getTime())) throw new HTTPError('Choose when it starts.', { status: 400 });
  const ahead = at.getTime() - Date.now();
  if (ahead < 4 * 60_000) throw new HTTPError('Pick a time at least 5 minutes from now, or go live now.', { status: 400 });
  if (ahead > 30 * 86_400_000) throw new HTTPError('You can plan up to 30 days ahead.', { status: 400 });
  await enforceCivility(me.id, 'post', title);
  const [{ planned }] = await sql`select count(*)::int as planned from public.spaces_scheduled where host_id = ${me.id} and started_at is null and starts_at > now() - interval '2 hours'`;
  if ((planned as number) >= MAX_PLANNED) throw new HTTPError(`You can have up to ${MAX_PLANNED} planned spaces.`, { status: 400 });
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  await sql`insert into public.spaces_scheduled (space_id, host_id, title, topic, starts_at) values (${id}, ${me.id}, ${title}, ${spaceTopic(body.topic)}, ${at.toISOString()})`;
  return { id };
});
