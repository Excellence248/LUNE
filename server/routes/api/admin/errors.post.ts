import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { requireNews } from '../../../utils/ready';

// Body: { fingerprint, fixed }. Marks an error as fixed (it comes back by itself if it happens again), or not.
// Housekeeping about the app, not about a member, so it isn't in the audit log.
export default defineHandler(async (event) => {
  await requirePermission(event, 'admin.panel');
  await requireNews();
  const { fingerprint, fixed } = ((await readBody<Record<string, unknown>>(event)) ?? {}) as Record<string, unknown>;
  if (typeof fingerprint !== 'string' || typeof fixed !== 'boolean') throw new HTTPError('Invalid request.', { status: 400 });
  await sql`update public.app_errors set fixed_at = case when ${fixed} then now() end where fingerprint = ${fingerprint}`;
  return { ok: true };
});
