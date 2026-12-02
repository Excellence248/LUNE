import { defineHandler } from 'nitro';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { extrasReady } from '../../../utils/extras';

// The caller's privacy switches. available: false until the social extras migration has run.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  if (!(await extrasReady())) return { available: false, hide_last_seen: false };
  const [row] = await sql`select hide_last_seen from public.presence where user_id = ${profile.id}`;
  return { available: true, hide_last_seen: !!row?.hide_last_seen };
});
