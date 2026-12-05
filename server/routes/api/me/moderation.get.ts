import { defineHandler } from 'nitro';
import { requireViewer } from '../../../utils/auth';
import { APPEALABLE, APPEAL_DAYS, appealsReady } from '../../../utils/appeals';
import { sql } from '../../../utils/db';

// What admins did to you in the last 60 days (a removed post, reply, story or message, or a suspension), the reason
// given, a copy of what was removed, and where your appeal stands. Only about you; nobody else's actions.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  const ready = await appealsReady();
  const items = ready
    ? await sql`
        select a.id, a.action, a.reason, a.created_at,
          left(coalesce(a.details ->> 'content', ''), 400) as content,
          (a.created_at > now() - make_interval(days => ${APPEAL_DAYS}) and ap.id is null) as can_appeal,
          ap.status as appeal_status, ap.decision_note, ap.outcome, ap.created_at as appealed_at
        from public.admin_actions a
        left join public.appeals ap on ap.action_id = a.id
        where a.target_profile_id = ${profile.id} and a.action = any(${[...APPEALABLE]}::text[]) and a.created_at > now() - interval '60 days'
        order by a.created_at desc limit 30`
    : await sql`
        select a.id, a.action, a.reason, a.created_at, left(coalesce(a.details ->> 'content', ''), 400) as content,
          false as can_appeal, null::text as appeal_status, null::text as decision_note, null::text as outcome, null::timestamptz as appealed_at
        from public.admin_actions a
        where a.target_profile_id = ${profile.id} and a.action = any(${[...APPEALABLE]}::text[]) and a.created_at > now() - interval '60 days'
        order by a.created_at desc limit 30`;
  return { available: ready, items };
});
