import { defineHandler } from 'nitro';
import { sql } from '../../../utils/db';

// Live spaces: those whose host polled in the last 20 seconds, with how many people are in each and a few faces.
// Counted here, not reported by the host's browser.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const rows = await sql`
    select l.lobby - 'banned' as lobby, l.host_id, count(m.member_id)::int as people,
      coalesce((array_agg(jsonb_build_object('name', m.meta->>'name', 'avatar', m.meta->>'avatar') order by (m.meta->>'role' = 'speaker') desc, m.member_id)
        filter (where m.member_id <> l.host_id))[1:4], '{}') as faces
    from public.spaces_live l
    left join public.space_members m on m.space_id = l.space_id and m.last_seen > now() - interval '10 seconds'
    where l.last_seen > now() - interval '20 seconds'
    group by l.space_id order by people desc, l.last_seen desc limit 50`;
  return rows.map(row => ({ ...(row.lobby as object), hostId: row.host_id, listeners: Math.max(0, (row.people as number) - 1), faces: row.faces }));
});
