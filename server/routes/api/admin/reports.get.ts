import { defineHandler } from 'nitro';
import { getQuery } from 'nitro/h3';
import { requirePermission } from '../../../utils/auth';
import { PAGE_SIZE, listParams, paged } from '../../../utils/admin';
import { sql } from '../../../utils/db';
import { articlesReady } from '../../../utils/articles';
import { reportsExtended } from '../../../utils/reports';

// Reports, newest first (?status=open|resolved|dismissed, default open), with what was reported.
// Stories and chat messages show the copy kept when they were reported (and whether a picture came with it).
export default defineHandler(async (event) => {
  await requirePermission(event, 'admin.panel');
  const { offset } = listParams(event);
  const status = ['open', 'resolved', 'dismissed'].includes(String(getQuery(event).status)) ? String(getQuery(event).status) : 'open';
  if (!(await reportsExtended())) {
    const rows = await sql`
      select r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.created_at, r.resolved_at,
        rp.username as reporter_username, tp.username as target_username, r.target_profile_id,
        coalesce(po.content, re.content) as content, po.image_url, false as chat_picture,
        (po.id is null and re.id is null and r.target_type <> 'profile') as removed,
        (select count(*) from public.reports o where o.target_type = r.target_type and o.target_id = r.target_id and o.status = 'open')::int as open_reports
      from public.reports r
      left join public.profiles rp on rp.id = r.reporter_id
      left join public.profiles tp on tp.id = r.target_profile_id
      left join public.posts po on r.target_type = 'post' and po.id = r.target_id
      left join public.replies re on r.target_type = 'reply' and re.id = r.target_id
      where r.status = ${status}
      order by r.created_at desc, r.id desc
      limit ${PAGE_SIZE + 1} offset ${offset}`;
    return paged(rows);
  }
  const rows = await sql`
    select r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.created_at, r.resolved_at,
      rp.username as reporter_username, tp.username as target_username, r.target_profile_id,
      coalesce(po.content, re.content, nullif(r.snapshot, '')) as content,
      coalesce(po.image_url, r.snapshot_media) as image_url, r.snapshot_picture as chat_picture,
      (case r.target_type
        when 'post' then po.id is null
        when 'reply' then re.id is null
        when 'story' then st.id is null
        when 'message' then (dm.id is null or dm.deleted_at is not null)
        when 'group_message' then (gm.id is null or gm.deleted_at is not null)
        else false end) as removed,
      (select count(*) from public.reports o where o.target_type = r.target_type and o.target_id = r.target_id and o.status = 'open')::int as open_reports
    from public.reports r
    left join public.profiles rp on rp.id = r.reporter_id
    left join public.profiles tp on tp.id = r.target_profile_id
    left join public.posts po on r.target_type = 'post' and po.id = r.target_id
    left join public.replies re on r.target_type = 'reply' and re.id = r.target_id
    left join public.stories st on r.target_type = 'story' and st.id = r.target_id
    left join public.direct_messages dm on r.target_type = 'message' and dm.id = r.target_id
    left join public.group_messages gm on r.target_type = 'group_message' and gm.id = r.target_id
    where r.status = ${status}
    order by r.created_at desc, r.id desc
    limit ${PAGE_SIZE + 1} offset ${offset}`;
  // Articles live in a newer table, so they are looked up on their own: the list still works before its migration.
  const articles = rows.filter(row => row.target_type === 'article').map(row => row.target_id as string);
  if (articles.length && (await articlesReady())) {
    const up = new Set((await sql`select id from public.articles where id = any(${articles}::uuid[]) and published_at is not null and removed_at is null`).map(row => row.id));
    for (const row of rows) if (row.target_type === 'article') row.removed = !up.has(row.target_id);
  }
  return paged(rows);
});
