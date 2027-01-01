import { defineHandler } from 'nitro';
import { ageStatus } from '../../utils/age';
import { sql } from '../../utils/db';
import { getViewer, waitingFor } from '../../utils/auth';

// The signed-in account and its profile, or { account: null } for guests. ageStatus says whether the
// member still has to confirm a date of birth ('required'), may use Lune ('ok') or is too young ('underage').
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const viewer = await getViewer(event);
  if (!viewer) return { account: null, profile: null, ageStatus: null, secondStep: !!waitingFor(event) };
  if (viewer.sessionId) await sql`update public.wallet_sessions set last_seen_at = now() where id = ${viewer.sessionId} and last_seen_at < now() - interval '10 minutes'`;
  return {
    account: { kind: viewer.kind, email: viewer.email, emailVerified: viewer.emailVerified },
    profile: viewer.profile,
    ageStatus: await ageStatus(viewer.profile.id),
  };
});
