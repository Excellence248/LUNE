import { defineHandler } from 'nitro';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';

// The words the caller has muted (newest first). Empty until the feature's table exists.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  const [ready] = await sql`select to_regclass('public.muted_words') is not null as ok`;
  if (!ready?.ok) return [];
  const rows = await sql`select word from public.muted_words where user_id = ${profile.id} order by created_at desc`;
  return rows.map(row => row.word as string);
});
