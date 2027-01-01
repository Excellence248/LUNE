import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer } from '../../../../utils/auth';
import { rateLimit } from '../../../../utils/limits';
import { sql } from '../../../../utils/db';
import { enforceCivility } from '../../../../utils/moderation';
import { SPACE_REACTIONS, cutAudio, spaceParam } from '../../../../utils/spaces';

interface Body { event?: unknown; to?: unknown; payload?: { type?: unknown; id?: unknown; text?: unknown; emoji?: unknown } }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** What a co-host may also do. Only the host ends the space or chooses co-hosts. */
const MODERATE = ['promote', 'demote', 'mute', 'lower', 'remove', 'unchat'];
const HOST_ONLY = ['end', 'cohost', 'uncohost'];
const CHAT_MAX = 300;

// Body: { event, to?, payload }.
//   control   { type }  from the host or a co-host: promote | demote | mute | lower (a hand) | remove, each `to` one
//                       member; unchat { id } hides a chat line; and from the host only: cohost | uncohost, end.
//   chat      { id, text }   reaction { emoji }   from anyone in the space.
// Everything is rebuilt here from checked values; nothing else a browser sends is passed on.
export default defineHandler(async (event) => {
  const space = spaceParam(event);
  const { profile } = await requireAdultViewer(event);
  const body = ((await readBody<Body>(event)) ?? {}) as Body;
  const payload = body.payload ?? {};
  await rateLimit('spaceSend', profile.id);

  const [room] = await sql`
    select l.host_id, l.lobby,
      exists (select 1 from public.space_members m where m.space_id = l.space_id and m.member_id = ${profile.id} and m.last_seen > now() - interval '10 seconds') as here,
      exists (select 1 from public.space_members m where m.space_id = l.space_id and m.member_id = ${profile.id} and m.last_seen > now() - interval '10 seconds' and m.meta->>'cohost' = 'true') as cohost
    from public.spaces_live l where l.space_id = ${space}`;
  const isHost = room?.host_id === profile.id;
  // Everything is stored as 'control', the kind the table has always taken; `type` says what it is.
  const post = (to: string | null, content: { type: string } & Record<string, unknown>) => sql`
    insert into public.space_signals (space_id, from_id, to_id, event, payload)
    values (${space}, ${profile.id}, ${to}, 'control', ${JSON.stringify(content)}::jsonb)`;

  if (body.event === 'chat' || body.event === 'reaction') {
    if (!room?.here) throw new HTTPError('Join the space first.', { status: 409 });
    if (body.event === 'reaction') {
      await rateLimit('spaceReact', profile.id);
      if (!SPACE_REACTIONS.includes(payload.emoji as string)) throw new HTTPError('Unknown reaction.', { status: 400 });
      await post(null, { type: 'reaction', emoji: payload.emoji });
      return { ok: true };
    }
    await rateLimit('spaceChat', profile.id);
    const text = typeof payload.text === 'string' ? payload.text.replace(/\p{Cc}+/gu, ' ').trim() : '';
    if (!text || [...text].length > CHAT_MAX) throw new HTTPError(`Write 1 to ${CHAT_MAX} characters.`, { status: 400 });
    if (typeof payload.id !== 'string' || !UUID.test(payload.id)) throw new HTTPError('Invalid message.', { status: 400 });
    if ((room.lobby as { chat?: boolean }).chat === false && !isHost && !room.cohost) throw new HTTPError('The host turned chat off.', { status: 403 });
    const [{ allowed }] = await sql`select public.has_permission(${profile.id}, 'post.create') as allowed`;
    if (!allowed) throw new HTTPError('Your account can’t chat right now.', { status: 403 });
    await enforceCivility(profile.id, 'message', text);
    await post(null, { type: 'chat', id: payload.id, text, name: profile.username, display: profile.display_name, avatar: profile.avatar_url });
    return { ok: true };
  }

  if (body.event !== 'control') throw new HTTPError('Unknown event', { status: 400 });
  const type = String(payload.type ?? '');
  if (!MODERATE.includes(type) && !HOST_ONLY.includes(type)) throw new HTTPError('Unknown control', { status: 400 });
  if (!isHost && !(room?.cohost && MODERATE.includes(type))) throw new HTTPError('Only the host can do that.', { status: 403 });

  if (type === 'end') { await post(null, { type }); return { ok: true }; }
  if (type === 'unchat') {
    if (typeof payload.id !== 'string' || !UUID.test(payload.id)) throw new HTTPError('Invalid message.', { status: 400 });
    await post(null, { type, id: payload.id });
    // Anyone who hasn't fetched the line yet never will.
    await sql`delete from public.space_signals where space_id = ${space} and payload->>'type' = 'chat' and payload->>'id' = ${payload.id}`;
    return { ok: true };
  }

  const to = typeof body.to === 'string' && UUID.test(body.to) ? body.to : null;
  if (!to || to === profile.id) throw new HTTPError('Choose someone in the space.', { status: 400 });
  if (to === room.host_id) throw new HTTPError('The host can’t be changed.', { status: 403 });
  const [target] = await sql`select meta from public.space_members where space_id = ${space} and member_id = ${to}`;
  const targetMeta = target?.meta as { cohost?: boolean; media?: { session?: string } | null } | undefined;
  if (!targetMeta && type !== 'remove') throw new HTTPError('They have left the space.', { status: 404 });
  if (!isHost && targetMeta?.cohost) throw new HTTPError('Only the host can do that to a co-host.', { status: 403 });

  // Recorded before the message goes out, so the member's next poll is already allowed (or no longer allowed) to speak.
  const flags: Record<string, object> = { promote: { promoted: true }, demote: { promoted: false, cohost: false }, cohost: { promoted: true, cohost: true }, uncohost: { cohost: false } };
  if (flags[type]) await sql`update public.space_members set meta = meta || ${JSON.stringify(flags[type])}::jsonb where space_id = ${space} and member_id = ${to}`;
  if (type === 'remove') {
    await sql`
      update public.spaces_live set lobby = jsonb_set(lobby, '{banned}', coalesce(lobby->'banned', '[]'::jsonb) || to_jsonb(${to}::text))
      where space_id = ${space} and not coalesce(lobby->'banned', '[]'::jsonb) ? ${to}`;
    await sql`delete from public.space_members where space_id = ${space} and member_id = ${to}`;
    if (targetMeta?.media?.session) await cutAudio(targetMeta.media.session);
  }
  await post(to, { type });
  return { ok: true };
});
