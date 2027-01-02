import { defineHandler } from 'nitro';
import { getRouterParam } from 'nitro/h3';
import { put } from '@vercel/blob';
import { uuidParam } from '../../../../utils/admin';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { MB, blobConfigured } from '../../../../utils/media';
import { readParts, requireOpen } from '../../../../utils/recordings';
import { requireNews } from '../../../../utils/ready';

// The host stopped recording → { id } of the finished replay, or { id: null } if it was too short to keep.
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await requireNews();
  const id = uuidParam(getRouterParam(event, 'id'));
  const open = await requireOpen(id, profile.id);
  const size = open.bytes as number;
  if (!size || (open.duration_ms as number) < 5000) {
    await sql`delete from public.space_recordings where id = ${id}`;
    return { id: null };
  }
  await sql`update public.space_recordings set ended_at = now() where id = ${id}`;
  if (blobConfigured()) {
    // One file on the CDN. If that fails the parts stay where they are, and it plays from there.
    try {
      const pieces: Buffer[] = [];
      for (let at = 0; at < size; at += 4 * MB) pieces.push(await readParts(id, at, Math.min(at + 4 * MB, size) - 1));
      const { url } = await put(`spaces/${id}`, Buffer.concat(pieces), { access: 'public', contentType: open.mime as string, addRandomSuffix: true });
      await sql`update public.space_recordings set blob_url = ${url} where id = ${id}`;
      await sql`delete from public.space_recording_parts where recording_id = ${id}`;
    } catch (error) { console.error('Recording to Blob', error); }
  }
  return { id };
});
