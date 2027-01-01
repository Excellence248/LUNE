import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../../utils/admin';
import { parseRange } from '../../../../utils/audio';
import { sql } from '../../../../utils/db';
import { MB } from '../../../../utils/media';
import { requireNews } from '../../../../utils/ready';
import { KEEP_DAYS, readParts } from '../../../../utils/recordings';

// The sound of a recorded space. From Blob when it is there; otherwise from the database, at most 1 MB at a time (the
// player asks for the next piece as it goes, so nobody downloads two hours to hear two minutes).
export default defineHandler(async (event) => {
  await requireNews();
  const id = uuidParam(getRouterParam(event, 'id'));
  const [row] = await sql`select mime, bytes, blob_url from public.space_recordings where id = ${id} and ended_at > now() - make_interval(days => ${KEEP_DAYS}) and bytes > 0`;
  if (!row) throw new HTTPError('Not found', { status: 404 });
  const range = event.req.headers.get('range');
  if (!range || range.startsWith('bytes=0-')) await sql`update public.space_recordings set plays = plays + 1 where id = ${id}`.catch(() => undefined);
  if (row.blob_url) return new Response(null, { status: 302, headers: { Location: row.blob_url as string, 'Cache-Control': 'no-store' } });
  const size = row.bytes as number;
  const headers: Record<string, string> = { 'Content-Type': row.mime as string, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' };
  const asked = parseRange(range ?? 'bytes=0-', size);
  if (asked === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const start = asked?.start ?? 0, end = Math.min(asked?.end ?? size - 1, start + MB - 1);
  const bytes = await readParts(id, start, end);
  if (!range && end === size - 1) return new Response(bytes, { headers: { ...headers, 'Content-Length': String(bytes.length) } });
  return new Response(bytes, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(bytes.length) } });
});
