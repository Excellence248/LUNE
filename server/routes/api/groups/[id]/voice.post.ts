import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { MAX_VOICE_BYTES, MAX_VOICE_MS, MIN_VOICE_MS, parsePeaks, sniffAudio } from '../../../../utils/audio';
import { requirePermission } from '../../../../utils/auth';
import { isUuid } from '../../../../utils/calls';
import { sql } from '../../../../utils/db';
import { groupError, groupVoiceReady, loadGroupMessage, membershipOf, notifyGroup, requireGroups } from '../../../../utils/groups';
import { rateLimit } from '../../../../utils/limits';

// Body: the raw recording (WebM, Ogg or MP4 audio, up to 3 MB). Headers: X-Duration-Ms (500 to 120000), X-Peaks
// (optional waveform values) and X-Reply-To (optional, a message in this group). Sends it as a voice message that
// only members of the group can play. Voice notes are not text, so members report them like any other message.
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'message.send');
  await requireGroups();
  await rateLimit('voice', me.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const group = await membershipOf(id, me.id);
  if (!(await groupVoiceReady())) throw new HTTPError('Voice messages in groups aren’t available yet. Please try again soon.', { status: 503 });
  const duration = Number(event.req.headers.get('x-duration-ms'));
  if (!Number.isInteger(duration) || duration < MIN_VOICE_MS || duration > MAX_VOICE_MS) {
    throw new HTTPError('Voice messages must be between half a second and 2 minutes.', { status: 400 });
  }
  const bytes = new Uint8Array(await event.req.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_VOICE_BYTES) throw new HTTPError('That recording is too large. Keep voice messages under 2 minutes.', { status: 413 });
  const type = sniffAudio(bytes);
  if (!type) throw new HTTPError('That recording is not a supported audio file.', { status: 415 });
  const peaks = parsePeaks(event.req.headers.get('x-peaks'));
  const replyHeader = event.req.headers.get('x-reply-to');
  if (replyHeader && !isUuid(replyHeader)) throw new HTTPError('Invalid reply.', { status: 400 });
  if (replyHeader) {
    const [found] = await sql`select 1 from public.group_messages where id = ${replyHeader} and group_id = ${id}`;
    if (!found) throw new HTTPError('The message you are replying to no longer exists.', { status: 404 });
  }
  const hex = '\\x' + Buffer.from(bytes).toString('hex');
  try {
    const [sent] = await sql`
      with note as (
        insert into public.group_voice_notes (group_id, sender_id, content_type, bytes, duration_ms, peaks)
        values (${id}, ${me.id}, ${type}, ${hex}::bytea, ${duration}, ${JSON.stringify(peaks)}::jsonb) returning id
      ), ins as (
        insert into public.group_messages (group_id, sender_id, kind, content, voice_id, reply_to_id)
        select ${id}, ${me.id}, 'voice', '', note.id, ${replyHeader || null} from note returning id, created_at
      ), bump as (
        update public.group_chats set last_message_at = (select created_at from ins) where id = ${id} returning id
      )
      select id from ins`;
    await notifyGroup(me.id, id, group.name, '🎤 Voice message');
    return await loadGroupMessage(sent.id as string);
  } catch (error) { return groupError(error); }
});
