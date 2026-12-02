import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { extrasReady } from '../../../../utils/extras';
import { rateLimit } from '../../../../utils/limits';

// Body: { typing: boolean }. Shows "typing…" to member :id for the next 10 seconds (the app repeats it
// while you keep typing), or clears it.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('typing', profile.id);
  const to = uuidParam(getRouterParam(event, 'id'));
  const { typing } = ((await readBody<{ typing?: unknown }>(event)) ?? {}) as { typing?: unknown };
  if (typeof typing !== 'boolean') throw new HTTPError('Send { typing: true | false }', { status: 400 });
  if (to === profile.id || !(await extrasReady())) return { ok: false };
  await sql`
    insert into public.presence (user_id, typing_to, typing_until)
    values (${profile.id}, ${typing ? to : null}, case when ${typing}::boolean then now() + interval '10 seconds' end)
    on conflict (user_id) do update set typing_to = excluded.typing_to, typing_until = excluded.typing_until, last_seen_at = now()`;
  return { ok: true };
});
