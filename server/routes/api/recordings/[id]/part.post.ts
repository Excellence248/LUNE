import { defineHandler } from 'nitro';
import { HTTPError, getQuery, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { sniffAudio } from '../../../../utils/audio';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { MAX_BYTES, MAX_MINUTES, PART_MAX, requireOpen } from '../../../../utils/recordings';
import { requireNews } from '../../../../utils/ready';

// Body: the next piece of sound. ?seq=0,1,2… and ?ms= how long the recording is so far. Sending the same piece twice is
// fine (a retry after a dropped answer); a piece out of order is refused.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await requireNews();
  await rateLimit('recordingPart', profile.id);
  const id = uuidParam(getRouterParam(event, 'id'));
  const query = getQuery(event) as Record<string, string | undefined>;
  const seq = Number(query.seq), ms = Number(query.ms);
  if (!Number.isInteger(seq) || seq < 0 || !Number.isInteger(ms) || ms < 0) throw new HTTPError('Invalid request.', { status: 400 });
  const bytes = new Uint8Array(await event.req.arrayBuffer());
  if (!bytes.length || bytes.length > PART_MAX) throw new HTTPError('Invalid recording.', { status: 413 });
  const open = await requireOpen(id, profile.id);
  if (seq === 0 && sniffAudio(bytes) !== open.mime) throw new HTTPError('Invalid recording.', { status: 415 });
  if ((open.bytes as number) + bytes.length > MAX_BYTES() || ms > (MAX_MINUTES() + 2) * 60_000) throw new HTTPError('This recording has reached its longest length.', { status: 413 });
  const [saved] = await sql`
    with r as (select id, bytes from public.space_recordings where id = ${id} and ended_at is null for update),
      p as (insert into public.space_recording_parts (recording_id, seq, starts_at, size, data)
        select r.id, ${seq}, r.bytes, ${bytes.length}, ${'\\x' + Buffer.from(bytes).toString('hex')}::bytea from r
        where (select count(*) from public.space_recording_parts x where x.recording_id = r.id) = ${seq}
        on conflict do nothing returning recording_id)
    update public.space_recordings s set bytes = s.bytes + ${bytes.length}, duration_ms = greatest(s.duration_ms, ${ms}), last_part_at = now() from p where s.id = p.recording_id returning s.id`;
  if (!saved) {
    const [known] = await sql`select 1 from public.space_recording_parts where recording_id = ${id} and seq = ${seq} and size = ${bytes.length}`;
    if (!known) throw new HTTPError('A piece of this recording is missing.', { status: 409 });
  }
  return { ok: true };
});
