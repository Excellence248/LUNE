import { randomUUID } from 'node:crypto';
import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../../utils/auth';
import { sql } from '../../../../utils/db';
import { rateLimit } from '../../../../utils/limits';
import { requireNews } from '../../../../utils/ready';
import { hashBackupCode, newBackupCodes, newSecret, seal, setupLink } from '../../../../utils/totp';
import { rememberSecondStep, requireCode } from '../../../../utils/twoStep';

const freshCodes = async (profileId: string) => {
  const codes = newBackupCodes();
  await sql.transaction([
    sql`delete from public.backup_codes where profile_id = ${profileId}`,
    sql`insert into public.backup_codes (profile_id, hash) select ${profileId}, unnest(${codes.map(code => hashBackupCode(profileId, code))}::text[])`,
  ]);
  return codes;
};

/*
 * Two-step sign-in for the caller's account.
 *   { action: 'start' }         -> a new setup key for their authenticator app; nothing changes until it is confirmed
 *   { action: 'confirm', code } -> switches it on, and returns the backup codes (shown this once)
 *   { action: 'codes', code }   -> new backup codes; the old ones stop working
 *   { action: 'off', code }     -> switches it off
 */
export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  await requireNews();
  event.res.headers.set('Cache-Control', 'no-store');
  const body = ((await readBody<{ action?: unknown; code?: unknown }>(event)) ?? {}) as { action?: unknown; code?: unknown };

  if (body.action === 'start') {
    await rateLimit('twoStep', profile.id);
    const secret = newSecret();
    const [row] = await sql`
      insert into public.account_security (profile_id, two_step_id, two_step_secret) values (${profile.id}, ${randomUUID()}, ${seal(secret)})
      on conflict (profile_id) do update set two_step_id = excluded.two_step_id, two_step_secret = excluded.two_step_secret, two_step_last = 0
        where account_security.two_step_on is null
      returning profile_id`;
    if (!row) throw new HTTPError('Two-step sign-in is already on.', { status: 409 });
    return { secret, link: setupLink(secret, profile.username) };
  }
  if (body.action === 'confirm') {
    const [already] = await sql`select 1 from public.account_security where profile_id = ${profile.id} and two_step_on is not null`;
    if (already) throw new HTTPError('Two-step sign-in is already on.', { status: 409 });
    await requireCode(profile.id, body.code, { confirming: true });
    const codes = await freshCodes(profile.id);
    const [row] = await sql`update public.account_security set two_step_on = now() where profile_id = ${profile.id} and two_step_on is null returning two_step_id`;
    if (!row) throw new HTTPError('Two-step sign-in is already on.', { status: 409 });
    rememberSecondStep(event, profile.id, row.two_step_id as string, true);
    return { codes };
  }
  if (body.action === 'codes') {
    await requireCode(profile.id, body.code);
    return { codes: await freshCodes(profile.id) };
  }
  if (body.action === 'off') {
    await requireCode(profile.id, body.code);
    await sql.transaction([
      sql`delete from public.backup_codes where profile_id = ${profile.id}`,
      sql`update public.account_security set two_step_id = null, two_step_secret = null, two_step_on = null, two_step_last = 0 where profile_id = ${profile.id}`,
    ]);
    return { ok: true };
  }
  throw new HTTPError('Unknown action.', { status: 400 });
});
