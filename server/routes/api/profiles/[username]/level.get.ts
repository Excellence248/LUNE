import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { sql } from '../../../../utils/db';
import { levelFor, pointsReady } from '../../../../utils/points';

// A member's public Moon points, level and all-time rank (shown on their profile).
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const username = getRouterParam(event, 'username', { decode: true }) ?? '';
  if (!username || username.length > 64) throw new HTTPError('Profile not found', { status: 404 });
  const [profile] = await sql`select id from public.profiles where lower(username) = lower(${username})`;
  if (!profile) throw new HTTPError('Profile not found', { status: 404 });
  if (!(await pointsReady())) return { available: false };
  const [row] = await sql`
    select r.points, r.rank from (select m.profile_id, m.points, rank() over (order by m.points desc)::int as rank from public.moon_points('-infinity') m where m.points > 0) r
    where r.profile_id = ${profile.id}`;
  const points = (row?.points as number) ?? 0;
  return { available: true, points, rank: (row?.rank as number) ?? null, level: levelFor(points) };
});
