import { defineHandler } from 'nitro';
import { HTTPError, getCookie, readBody } from 'nitro/h3';
import { requireViewer } from '../../../../utils/auth';
import { isUuid } from '../../../../utils/calls';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { requireNews } from '../../../../utils/ready';
import { rememberSecondStep, startWalletSession } from '../../../../utils/twoStep';
import { SECOND_STEP_COOKIE, passedSecondStep } from '../../../../utils/wallet';

// Body: { id } signs out one wallet device; { others: true } signs out every device but this one, and makes the others
// give their second step again. Email sign-ins are ended by Neon Auth (/api/auth/revoke-other-sessions).
export default defineHandler(async (event) => {
  const { profile, kind, sessionId } = await requireViewer(event);
  await requireNews();
  await rateLimit('profile', profile.id);
  const body = ((await readBody<{ id?: unknown; others?: unknown }>(event)) ?? {}) as { id?: unknown; others?: unknown };
  if (body.others === true) {
    const [before] = await sql`select two_step_id, two_step_on from public.account_security where profile_id = ${profile.id}`;
    const now = new Date();
    await sql`
      insert into public.account_security (profile_id, signed_out_before) values (${profile.id}, ${now.toISOString()})
      on conflict (profile_id) do update set signed_out_before = excluded.signed_out_before`;
    await sql`delete from public.wallet_sessions where profile_id = ${profile.id} and id is distinct from ${sessionId ?? null}::uuid`;
    // A sign-in from before devices were listed has just been ended too, so this one gets a fresh one.
    if (kind === 'wallet' && !sessionId && profile.wallet_address) await startWalletSession(event, profile.id, profile.wallet_address, true);
    if (before?.two_step_on && passedSecondStep(getCookie(event, SECOND_STEP_COOKIE), profile.id, before.two_step_id as string)) rememberSecondStep(event, profile.id, before.two_step_id as string, true);
    return { ok: true };
  }
  if (!isUuid(body.id)) throw new HTTPError('Invalid request.', { status: 400 });
  await sql`delete from public.wallet_sessions where id = ${body.id} and profile_id = ${profile.id}`;
  return { ok: true };
});
