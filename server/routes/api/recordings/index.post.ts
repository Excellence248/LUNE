import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { requireNews } from '../../../utils/ready';
import { MAX_MINUTES, RECORDING_TYPES } from '../../../utils/recordings';

// Body: { space, mime }. Starts recording the space the caller is hosting right now → { id, maxMinutes }. From this moment
// everyone in the space sees that it is being recorded (poll.post.ts reads it from here, not from the host's app).
export default defineHandler(async (event) => {
  const me = await requirePermission(event, 'post.create');
  await requireNews();
  await rateLimit('recordingStart', me.id);
  const { space, mime } = ((await readBody<{ space?: unknown; mime?: unknown }>(event)) ?? {}) as { space?: unknown; mime?: unknown };
  if (typeof space !== 'string' || !RECORDING_TYPES.includes(mime as string)) throw new HTTPError('Invalid request.', { status: 400 });
  const [live] = await sql`select lobby->>'title' as title, lobby->>'topic' as topic from public.spaces_live where space_id = ${space} and host_id = ${me.id} and last_seen > now() - interval '30 seconds'`;
  if (!live) throw new HTTPError('Only the host can record a live space.', { status: 403 });
  // A reload left the last one open: it ends here, and this is a new one.
  await sql`update public.space_recordings set ended_at = now() where space_id = ${space} and ended_at is null and host_id = ${me.id}`;
  const [row] = await sql`
    insert into public.space_recordings (space_id, host_id, title, topic, mime) values (${space}, ${me.id}, ${live.title}, ${live.topic}, ${mime})
    on conflict do nothing returning id`;
  if (!row) throw new HTTPError('This space is already being recorded.', { status: 409 });
  return { id: row.id, maxMinutes: MAX_MINUTES() };
});
