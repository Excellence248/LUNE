import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { PAGE_SIZE, listParams, paged } from '../../../utils/admin';
import { appealsReady } from '../../../utils/appeals';
import { sql } from '../../../utils/db';

// Appeals, oldest first while open (?status=open|overturned|upheld, default open): who appealed, what the original
// decision was and why, a copy of what was removed, and what they say.
export default defineHandler(async (event) => {
  await requirePermission(event, 'admin.panel');
  if (!(await appealsReady())) return { available: false, items: [], hasMore: false };
  const { offset } = listParams(event);
  const status = ['open', 'overturned', 'upheld'].includes(String(getQuery(event).status)) ? String(getQuery(event).status) : 'open';
  const rows = await sql`
    select ap.id, ap.status, ap.message, ap.created_at, ap.decided_at, ap.decision_note, ap.outcome,
      mp.username as member_username, a.action, a.reason as original_reason, a.created_at as decided_on,
      coalesce(a.details ->> 'content', '') as content, a.details ->> 'image_url' as image_url,
      ap2.username as admin_username
    from public.appeals ap
    join public.admin_actions a on a.id = ap.action_id
    join public.profiles mp on mp.id = ap.user_id
    left join public.profiles ap2 on ap2.id = ap.decided_by
    where ap.status = ${status}
    order by case when ap.status = 'open' then ap.created_at end asc, ap.decided_at desc nulls last, ap.id
    limit ${PAGE_SIZE + 1} offset ${offset}`;
  return { available: true, ...paged(rows) };
});
