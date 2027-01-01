import { defineHandler } from 'nitro';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { newsReady } from '../../../../utils/ready';

// The caller's two-step sign-in, and the devices signed in with their wallet.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile, sessionId } = await requireViewer(event);
  if (!(await newsReady())) return { available: false, two_step: null, codes_left: 0, sessions: [] };
  const [[row], sessions] = await Promise.all([
    sql`select two_step_on, (select count(*)::int from public.backup_codes b where b.profile_id = ${profile.id}) as codes_left from public.account_security where profile_id = ${profile.id}`,
    sql`select id, device, created_at, last_seen_at from public.wallet_sessions where profile_id = ${profile.id} and expires_at > now() order by last_seen_at desc limit 50`,
  ]);
  return { available: true, two_step: row?.two_step_on ?? null, codes_left: row?.codes_left ?? 0, sessions: sessions.map(item => ({ ...item, current: item.id === sessionId })) };
});
