import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { PAGE_SIZE, listParams, paged } from '../../../utils/admin';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { newsReady } from '../../../utils/ready';

// Errors in the app, most recent first (?status=open | fixed).
export default defineHandler(async (event) => {
  await requirePermission(event, 'admin.panel');
  if (!(await newsReady())) return { available: false, items: [], hasMore: false };
  const { offset } = listParams(event);
  const fixed = getQuery(event).status === 'fixed';
  const rows = await sql`
    select fingerprint, source, message, stack, place, device, count, first_seen, last_seen, fixed_at from public.app_errors
    where (fixed_at is not null) = ${fixed} order by last_seen desc limit ${PAGE_SIZE + 1} offset ${offset}`;
  return { available: true, ...paged(rows) };
});
