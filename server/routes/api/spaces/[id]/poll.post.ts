import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer } from '../../../../utils/auth';
import { rateLimit } from '../../../../utils/limits';
import { sql } from '../../../../utils/db';
import { notifyBell, notifySpaceReminders } from '../../../../utils/bells';
import { enforceCivility } from '../../../../utils/moderation';
import { newsReady } from '../../../../utils/ready';
import { spaceParam, spaceTitle, spaceTopic, spacesReady } from '../../../../utils/spaces';

interface Body { meta?: Record<string, unknown>; lobby?: Record<string, unknown>; after?: unknown }

const AWAY_SECONDS = 180, AWAY_HOST_SECONDS = 300;

/*
 * One round trip of a space: record that the caller is present, and return the room, who is present and any
 * messages for them since `after`. Browsers call this about once a second. The browser only says what the caller
 * is doing (hand up, muted, wants to speak). Who they are, their name and picture, and whether they are host,
 * co-host or speaker all come from the server, so nobody can appear as someone else.
 */
export default defineHandler(async (event) => {
  const space = spaceParam(event);
  const { profile } = await requireAdultViewer(event);
  await rateLimit('spacePoll', profile.id);
  const body = ((await readBody<Body>(event)) ?? {}) as Body;
  const after = Number.isSafeInteger(body.after) ? (body.after as number) : 0;
  const wantsHost = body.meta?.role === 'host';
  // Their app went to the background. A phone may pause it any moment, so they keep their place for a few minutes
  // instead of the usual seconds. If it isn't paused, it keeps reporting and nobody sees a difference.
  const away = body.meta?.away === true;
  const grace = away ? (wantsHost ? AWAY_HOST_SECONDS : AWAY_SECONDS) : 0;
  const ready = await spacesReady();

  // Snapshot the newest message id before anything else: messages sent after it reach the next poll
  // instead of being skipped. Before the presence write, so nobody can message us before the snapshot.
  // The short lag leaves out ids whose insert may not have committed yet (ids are handed out before commit).
  const [{ last, host_id: hostNow, removed, blocked, planned_by: plannedBy }] = await sql.query(
    `select
       (select coalesce(max(id), 0)::bigint from public.space_signals where space_id = $1 and created_at < now() - interval '250 milliseconds') as last,
       (select host_id from public.spaces_live where space_id = $1 and last_seen > now() - interval '30 seconds') as host_id,
       exists (select 1 from public.spaces_live l where l.space_id = $1 and l.host_id <> $2 and public.is_blocked_between(l.host_id, $2)) as blocked,
       exists (select 1 from public.spaces_live l where l.space_id = $1 and l.lobby->'banned' ? $2::text) as removed,
       ${ready ? '(select s.host_id from public.spaces_scheduled s where s.space_id = $1)' : 'null::uuid'} as planned_by`, [space, profile.id]);
  if (removed) throw new HTTPError('The host removed you from this space.', { status: 403 });
  if (blocked) throw new HTTPError('You can’t join this space.', { status: 403 });

  let isHost = false;
  if (wantsHost) {
    const title = spaceTitle(body.lobby?.title);
    if (plannedBy && plannedBy !== profile.id) throw new HTTPError('Someone else planned this space.', { status: 409 });
    if (hostNow !== profile.id) {
      // Going live, not the every-second check-in of a host who already is.
      const [{ allowed }] = await sql`select public.has_permission(${profile.id}, 'post.create') as allowed`;
      if (!allowed) throw new HTTPError('Your account can’t host spaces right now.', { status: 403 });
      if (title) await enforceCivility(profile.id, 'post', title);
    }
    const lobby = {
      id: space, title: title || 'Audio space', topic: spaceTopic(body.lobby?.topic), chat: body.lobby?.chat !== false, requests: body.lobby?.requests !== false,
      hostId: profile.id, hostName: profile.username, hostAvatar: profile.avatar_url, startedAt: Date.now(), peak: 1,
    };
    // A host coming back (a new phone, a reload) leaves out what they don't know, so those settings stay as they were.
    // The first live host keeps the room; a host gone for 30 seconds can be replaced. A title is fixed once live.
    const [row] = await sql`
      insert into public.spaces_live (space_id, host_id, lobby, last_seen) values (${space}, ${profile.id}, ${JSON.stringify(lobby)}::jsonb, now() + make_interval(secs => ${grace}))
      on conflict (space_id) do update set host_id = excluded.host_id, last_seen = excluded.last_seen,
        lobby = case when spaces_live.host_id = excluded.host_id then excluded.lobby || jsonb_build_object(
          'banned', coalesce(spaces_live.lobby->'banned', '[]'::jsonb),
          'title', coalesce(spaces_live.lobby->'title', excluded.lobby->'title'),
          'topic', coalesce(nullif(excluded.lobby->'topic', 'null'::jsonb), spaces_live.lobby->'topic', 'null'::jsonb),
          'chat', case when ${typeof body.lobby?.chat === 'boolean'}::boolean then excluded.lobby->'chat' else coalesce(spaces_live.lobby->'chat', 'true'::jsonb) end,
          'requests', case when ${typeof body.lobby?.requests === 'boolean'}::boolean then excluded.lobby->'requests' else coalesce(spaces_live.lobby->'requests', 'true'::jsonb) end,
          'startedAt', coalesce(spaces_live.lobby->'startedAt', excluded.lobby->'startedAt'),
          'peak', greatest(coalesce((spaces_live.lobby->>'peak')::int, 1),
            (select count(*)::int from public.space_members m where m.space_id = ${space} and m.last_seen > now() - interval '10 seconds')))
          else excluded.lobby end
        where spaces_live.host_id = excluded.host_id or spaces_live.last_seen < now() - interval '30 seconds'
      returning host_id, (xmax = 0) as created`;
    isHost = row?.host_id === profile.id;
    if (!isHost) throw new HTTPError('Someone else is hosting this space.', { status: 409 });
    // A room that has just gone live (not a host reconnecting) tells the people who asked for that.
    if (row?.created) {
      await notifyBell(profile.id, 'live', { link: `/spaces/${space}`, text: lobby.title });
      if (plannedBy) {
        const [started] = await sql`update public.spaces_scheduled set started_at = now() where space_id = ${space} and started_at is null returning space_id`;
        if (started) await notifySpaceReminders(profile.id, space, lobby.title);
      }
    }
  }
  const wantsSpeaker = body.meta?.role === 'speaker';
  const meta = {
    id: profile.id, name: profile.username, display: profile.display_name, avatar: profile.avatar_url,
    hand: body.meta?.hand === true, muted: body.meta?.muted === true,
    recOk: body.meta?.recOk === true, // they agreed to be in the recording
    grace, role: isHost ? 'host' : 'listener', promoted: false, cohost: false, media: null, handAt: null,
  };
  // `promoted` and `cohost` are only ever set by send.post.ts, so a member claiming to be a speaker is one only
  // while a host has promoted them. `media` (their SFU session) only by media.post.ts.
  await sql`
    insert into public.space_members (space_id, member_id, meta, last_seen) values (${space}, ${profile.id}, ${JSON.stringify(meta)}::jsonb, now() + make_interval(secs => ${grace}))
    on conflict (space_id, member_id) do update set
      meta = excluded.meta || jsonb_build_object(
        'promoted', coalesce(space_members.meta->'promoted', 'false'::jsonb),
        'cohost', coalesce(space_members.meta->'cohost', 'false'::jsonb),
        'media', coalesce(space_members.meta->'media', 'null'::jsonb),
        'handAt', case when excluded.meta->>'hand' = 'true' then coalesce(nullif(space_members.meta->'handAt', 'null'::jsonb), to_jsonb((extract(epoch from now()) * 1000)::bigint)) else 'null'::jsonb end,
        'role', case
          when excluded.meta->>'role' = 'host' then 'host'
          when ${wantsSpeaker}::boolean and space_members.meta->>'promoted' = 'true' then 'speaker'
          else 'listener' end),
      last_seen = excluded.last_seen`;
  if (Math.random() < 0.05) await sql`delete from public.space_signals where created_at < now() - interval '2 minutes'`;

  const [members, signals, [room]] = await Promise.all([
    // `away`: in the background and not heard from for 10 seconds, so the phone has paused them.
    sql`
      select (meta - 'grace') || jsonb_build_object('away', coalesce((meta->>'grace')::int, 0) > 0 and last_seen < now() + make_interval(secs => (meta->>'grace')::int - 10)) as meta
      from public.space_members where space_id = ${space} and last_seen > now() - interval '10 seconds'`,
    sql`
      select id, from_id, to_id, case when payload->>'type' in ('chat', 'reaction') then payload->>'type' else event end as event, payload from public.space_signals
      where space_id = ${space} and id > ${after} and id <= ${last} and from_id <> ${profile.id} and (to_id is null or to_id = ${profile.id})
      order by id limit 200`,
    // `recording` comes from the recording itself, so a host can't record without everyone seeing it.
    sql.query(`select lobby - 'banned' ${(await newsReady()) ? `|| jsonb_build_object('recording', exists (
      select 1 from public.space_recordings r where r.space_id = $1 and r.ended_at is null and r.last_part_at > now() - interval '2 minutes'))` : ''} as lobby from public.spaces_live where space_id = $1`, [space]),
  ]);
  return { me: profile.id, members: members.map(row => row.meta), signals, last: Math.max(after, Number(last)), room: room?.lobby ?? null };
});
