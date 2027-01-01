import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { getViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { requireNews } from '../../../utils/ready';
import { KEEP_DAYS } from '../../../utils/recordings';

// One recorded space: what it was, whose, and how long. The sound itself is at ./audio.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  await requireNews();
  const id = uuidParam(getRouterParam(event, 'id'));
  const me = (await getViewer(event))?.profile.id ?? null;
  const [row] = await sql`
    select r.id, r.title, r.topic, r.started_at, r.duration_ms, r.plays, r.host_id, p.username as host_name, public.avatar_src(p) as host_avatar,
      r.ended_at + make_interval(days => ${KEEP_DAYS}) as until, coalesce(public.has_permission(${me}, 'content.remove_any'), false) as can_remove
    from public.space_recordings r join public.profiles p on p.id = r.host_id
    where r.id = ${id} and r.ended_at > now() - make_interval(days => ${KEEP_DAYS}) and r.bytes > 0 and (${me}::uuid is null or not public.is_blocked_between(r.host_id, ${me}))`;
  if (!row) throw new HTTPError('This recording is no longer available.', { status: 404 });
  return row;
});
