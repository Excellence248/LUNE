import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { parseRange } from '../../../utils/audio';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';

// A voice note sent in a group. Only people currently in that group can play it, and not once the sender has
// deleted the message. Supports byte ranges: Safari will not play audio without them, and every browser needs
// them to seek.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  const id = uuidParam(getRouterParam(event, 'id'));
  const [row] = await sql`
    select v.content_type, encode(v.bytes, 'base64') as data
    from public.group_voice_notes v
    where v.id = ${id}
      and exists (select 1 from public.group_members gm where gm.group_id = v.group_id and gm.user_id = ${profile.id})
      and exists (select 1 from public.group_messages m where m.voice_id = v.id and m.deleted_at is null)`;
  if (!row) throw new HTTPError('Voice message not found', { status: 404 });
  const audio = Buffer.from(row.data as string, 'base64');
  const headers: Record<string, string> = {
    'Content-Type': row.content_type as string,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable', // ids never change: replays don't re-read the database
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  };
  const range = parseRange(event.req.headers.get('range'), audio.length);
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${audio.length}` } });
  if (range) {
    const part = audio.subarray(range.start, range.end + 1);
    return new Response(part, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${audio.length}`, 'Content-Length': String(part.length) } });
  }
  return new Response(audio, { headers: { ...headers, 'Content-Length': String(audio.length) } });
});
