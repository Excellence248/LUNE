import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam, readBody } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { requireExtras } from '../../../../utils/extras';
import { rateLimit } from '../../../../utils/limits';

interface Body { pinned?: unknown; archived?: unknown; muted_hours?: unknown }
const MUTE_HOURS = [0, 8, 168, -1];

// Body: any of { pinned: boolean, archived: boolean, muted_hours: 0 | 8 | 168 | -1 } for your chat with
// member :id. muted_hours 0 unmutes, -1 mutes until you unmute. Only you ever see these.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await rateLimit('chatAction', profile.id);
  await requireExtras('Chat settings');
  const peer = uuidParam(getRouterParam(event, 'id'));
  if (peer === profile.id) throw new HTTPError('That’s you.', { status: 400 });
  const body = ((await readBody<Body>(event)) ?? {}) as Body;
  const pinned = typeof body.pinned === 'boolean' ? body.pinned : null;
  const archived = typeof body.archived === 'boolean' ? body.archived : null;
  const mute = MUTE_HOURS.includes(body.muted_hours as number) ? (body.muted_hours as number) : null;
  if (pinned === null && archived === null && mute === null) throw new HTTPError('Nothing to change.', { status: 400 });
  // null leaves a setting as it is. Muting "always" is 100 years.
  const [row] = await sql`
    insert into public.chat_settings (user_id, peer_id, pinned_at, archived_at, muted_until)
    values (${profile.id}, ${peer},
      case when ${pinned}::boolean then now() end,
      case when ${archived}::boolean then now() end,
      case when ${mute}::int > 0 then now() + make_interval(hours => ${mute}::int) when ${mute}::int = -1 then now() + interval '100 years' end)
    on conflict (user_id, peer_id) do update set
      pinned_at = case when ${pinned}::boolean is null then public.chat_settings.pinned_at else excluded.pinned_at end,
      archived_at = case when ${archived}::boolean is null then public.chat_settings.archived_at else excluded.archived_at end,
      muted_until = case when ${mute}::int is null then public.chat_settings.muted_until else excluded.muted_until end
    returning pinned_at, archived_at, muted_until`;
  return { pinned: !!row.pinned_at, archived: !!row.archived_at, muted: !!row.muted_until && new Date(row.muted_until as string).getTime() > Date.now() };
});
