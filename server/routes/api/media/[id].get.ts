import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { uuidParam } from '../../../utils/admin';
import { parseRange } from '../../../utils/audio';
import { sql } from '../../../utils/db';
import { imageHeaders } from '../../../utils/images';
import { mediaStorageReady } from '../../../utils/media';

// An uploaded picture or video. Files kept in Blob are sent on to the CDN (a cacheable redirect); files kept in
// the database are served from here. Videos answer byte ranges: Safari won't play a video without them, and every
// browser needs them to skip ahead.
export default defineHandler(async (event) => {
  const id = uuidParam(getRouterParam(event, 'id'));
  const [row] = (await mediaStorageReady())
    ? await sql`select content_type, blob_url, case when blob_url is null then encode(bytes, 'base64') end as data from public.media where id = ${id}`
    : await sql`select content_type, null::text as blob_url, encode(bytes, 'base64') as data from public.media where id = ${id}`;
  if (!row) throw new HTTPError('Not found', { status: 404 });
  if (row.blob_url && (row.content_type as string).startsWith('video/')) {
    // Videos play (and skip ahead) straight from the CDN.
    return new Response(null, { status: 302, headers: { Location: row.blob_url as string, 'Cache-Control': 'public, max-age=86400, s-maxage=2592000' } });
  }
  if (row.blob_url) {
    // Pictures are resized by Vercel's image service (see sized() in src/lib/images.ts), which needs the picture
    // itself, not a redirect. It keeps each size cached, so this runs once per size.
    const upstream = await fetch(row.blob_url as string).catch(() => null);
    if (!upstream?.ok) throw new HTTPError('Not found', { status: 404 });
    const picture = Buffer.from(await upstream.arrayBuffer());
    return new Response(picture, { headers: { ...imageHeaders(row.content_type as string), 'Content-Length': String(picture.length) } });
  }
  const bytes = Buffer.from(row.data as string, 'base64');
  const headers: Record<string, string> = { ...imageHeaders(row.content_type as string), 'Accept-Ranges': 'bytes' };
  const range = parseRange(event.req.headers.get('range'), bytes.length);
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.length}` } });
  if (range) {
    const part = bytes.subarray(range.start, range.end + 1);
    return new Response(part, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${bytes.length}`, 'Content-Length': String(part.length) } });
  }
  return new Response(bytes, { headers: { ...headers, 'Content-Length': String(bytes.length) } });
});
