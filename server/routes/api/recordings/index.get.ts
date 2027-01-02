import { defineHandler } from 'nitro';
import { getViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { newsReady } from '../../../utils/ready';
import { KEEP_DAYS, tidyRecordings } from '../../../utils/recordings';

// Recorded spaces anyone can replay, newest first.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  if (!(await newsReady())) return { available: false, items: [] };
  if (Math.random() < 0.1) await tidyRecordings().catch(error => console.error('Recordings', error));
  const me = (await getViewer(event))?.profile.id ?? null;
  const items = await sql`
    select r.id, r.title, r.topic, r.started_at, r.duration_ms, r.plays, r.host_id, p.username as host_name, public.avatar_src(p) as host_avatar
    from public.space_recordings r join public.profiles p on p.id = r.host_id
    where r.ended_at > now() - make_interval(days => ${KEEP_DAYS}) and r.bytes > 0 and (${me}::uuid is null or not public.is_blocked_between(r.host_id, ${me}))
    order by r.started_at desc limit 30`;
  return { available: true, items };
});
