import { HTTPError } from 'nitro/h3';
import { sql } from './db';
import { MB, blobConfigured, deleteBlobs } from './media';

/*
 * Recorded spaces. The host's browser mixes the sound and sends it here in parts while the space runs, so a phone that
 * dies loses a few seconds, not the whole recording. When it ends, the parts become one file in Vercel Blob if a store
 * is connected; otherwise they stay in the database, which is why those recordings are kept shorter.
 */
export const KEEP_DAYS = 30;
export const PART_MAX = MB;
export const MAX_MINUTES = () => (blobConfigured() ? 120 : 30);
export const MAX_BYTES = () => (blobConfigured() ? 60 * MB : 15 * MB);
/** A host who vanished: after this long without a new part, what is there is the recording. */
const STALE_MINUTES = 15;

export const RECORDING_TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg'];

/** Ends what was left open, and deletes recordings past their 30 days. Runs now and then from the list. */
export const tidyRecordings = async () => {
  await sql`update public.space_recordings set ended_at = last_part_at where ended_at is null and last_part_at < now() - make_interval(mins => ${STALE_MINUTES})`;
  const gone = await sql`
    delete from public.space_recordings where ended_at is not null and (ended_at < now() - make_interval(days => ${KEEP_DAYS}) or bytes = 0) returning blob_url`;
  await deleteBlobs(gone.flatMap(row => (row.blob_url ? [row.blob_url as string] : [])));
};

/** The bytes from `start` to `end` (inclusive) of a recording kept in the database. */
export const readParts = async (id: string, start: number, end: number) => {
  const rows = await sql`
    select encode(substring(data from greatest(${start} - starts_at, 0) + 1 for least(${end} + 1, starts_at + size) - greatest(${start}, starts_at)), 'base64') as data
    from public.space_recording_parts where recording_id = ${id} and starts_at <= ${end} and starts_at + size > ${start} order by seq`;
  return Buffer.concat(rows.map(row => Buffer.from(row.data as string, 'base64')));
};

/** The caller's own recording while it is still running. */
export const requireOpen = async (id: string, host: string) => {
  const [row] = await sql`select id, mime, bytes, duration_ms from public.space_recordings where id = ${id} and host_id = ${host} and ended_at is null`;
  if (!row) throw new HTTPError('This recording has ended.', { status: 409 });
  return row;
};
