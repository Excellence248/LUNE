import { defineHandler } from 'nitro';
import { sql } from '../../../utils/db';
import { spaceParam, spacesReady } from '../../../utils/spaces';

// What a space is, before joining it: { state: 'live' | 'planned' | 'over', title, … }. Anyone may look.
export default defineHandler(async (event) => {
  const space = spaceParam(event);
  event.res.headers.set('Cache-Control', 'no-store');
  const [live] = await sql`
    select l.lobby, l.host_id, (select count(*)::int from public.space_members m where m.space_id = l.space_id and m.last_seen > now() - interval '10 seconds') as people
    from public.spaces_live l where l.space_id = ${space} and l.last_seen > now() - interval '20 seconds'`;
  if (live) {
    const { title, topic, hostName, hostAvatar, startedAt } = live.lobby as Record<string, unknown>;
    return { state: 'live', title, topic, hostId: live.host_id, hostName, hostAvatar, startedAt, people: live.people };
  }
  if (await spacesReady()) {
    const [row] = await sql`
      select s.title, s.topic, s.starts_at, s.host_id, p.username, public.avatar_src(p) as avatar from public.spaces_scheduled s join public.profiles p on p.id = s.host_id
      where s.space_id = ${space} and s.started_at is null and s.starts_at > now() - interval '2 hours'`;
    if (row) return { state: 'planned', title: row.title, topic: row.topic, hostId: row.host_id, hostName: row.username, hostAvatar: row.avatar, startsAt: row.starts_at };
  }
  return { state: 'over' };
});
