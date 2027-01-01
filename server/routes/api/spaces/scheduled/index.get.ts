import { defineHandler } from 'nitro';
import { getViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { spacesReady } from '../../../../utils/spaces';

// Planned spaces, soonest first → { available, items }. One that is two hours late is taken off the list.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  if (!(await spacesReady())) return { available: false, items: [] };
  const me = (await getViewer(event))?.profile.id ?? null;
  const items = await sql`
    select s.space_id as id, s.title, s.topic, s.starts_at as "startsAt", s.host_id as "hostId", p.username as "hostName", public.avatar_src(p) as "hostAvatar",
      (select count(*)::int from public.space_reminders r where r.space_id = s.space_id) as waiting,
      exists (select 1 from public.space_reminders r where r.space_id = s.space_id and r.member_id = ${me}) as reminded
    from public.spaces_scheduled s join public.profiles p on p.id = s.host_id
    where s.started_at is null and s.starts_at > now() - interval '2 hours' and (${me}::uuid is null or not public.is_blocked_between(s.host_id, ${me}))
    order by s.starts_at limit 50`;
  return { available: true, items };
});
