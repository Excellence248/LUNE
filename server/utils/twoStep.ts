import { HTTPError, setCookie, type H3Event } from 'nitro/h3';
import { sql } from './db';
import { rateLimit } from './limits';
import { isLocalHost } from './requestGuard';
import { hashBackupCode, matchCode, unseal } from './totp';
import { SECOND_STEP_COOKIE, SECOND_STEP_DAYS, SESSION_DAYS, WALLET_COOKIE, createSecondStep, createWalletSession } from './wallet';

/** Checks a code from the member's authenticator app, or one of their backup codes (which it uses up). Throws if it's wrong. */
export const requireCode = async (profileId: string, input: unknown, { confirming = false } = {}) => {
  await rateLimit('twoStep', profileId);
  const typed = typeof input === 'string' ? input.trim() : '';
  const wrong = new HTTPError('That code isn’t right. Check your authenticator app and try the newest one.', { status: 400 });
  const [row] = await sql`select two_step_secret, two_step_last::float8 as last from public.account_security where profile_id = ${profileId} and two_step_secret is not null and (two_step_on is not null or ${confirming})`;
  if (!row) throw new HTTPError('Two-step sign-in isn’t on.', { status: 409 });
  const digits = typed.replace(/\s/g, '');
  if (/^\d{6}$/.test(digits)) {
    const secret = unseal(row.two_step_secret as string);
    const step = secret ? matchCode(secret, digits, Number(row.last)) : null;
    if (step === null) throw wrong;
    // Two requests with the same code: only the first gets through.
    const [used] = await sql`update public.account_security set two_step_last = ${step} where profile_id = ${profileId} and two_step_last < ${step} returning profile_id`;
    if (!used) throw wrong;
    return;
  }
  if (confirming || typed.length < 12 || typed.length > 40) throw wrong;
  const [used] = await sql`delete from public.backup_codes where profile_id = ${profileId} and hash = ${hashBackupCode(profileId, typed)} returning hash`;
  if (!used) throw wrong;
};

const cookie = (event: H3Event, name: string, value: string, days?: number) => setCookie(event, name, value, {
  httpOnly: true, sameSite: 'lax', secure: !isLocalHost(event.req.headers.get('host')), path: '/', ...(days ? { maxAge: days * 86400 } : {}),
});

/** Remembers that this device passed the second step: for 30 days, or until the browser closes (12 hours at most). */
export const rememberSecondStep = (event: H3Event, profileId: string, twoStepId: string, remember: boolean) =>
  cookie(event, SECOND_STEP_COOKIE, createSecondStep(profileId, twoStepId, remember), remember ? SECOND_STEP_DAYS : undefined);

/** "iPhone", "Android phone", "Windows · Chrome": enough to recognise a device by. */
export const deviceName = (agent: string | null) => {
  const ua = agent ?? '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const system = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Unknown device';
  return browser ? `${system} · ${browser}` : system;
};

/** Signs this device in with a wallet, in a way that can be ended from another device. */
export const startWalletSession = async (event: H3Event, profileId: string, wallet: string, listed: boolean) => {
  let id: string | undefined;
  if (listed) {
    const [row] = await sql`
      insert into public.wallet_sessions (profile_id, device, expires_at) values (${profileId}, ${deviceName(event.req.headers.get('user-agent'))}, now() + make_interval(days => ${SESSION_DAYS})) returning id`;
    id = row.id as string;
    await sql`delete from public.wallet_sessions where profile_id = ${profileId} and expires_at < now()`;
  }
  cookie(event, WALLET_COOKIE, createWalletSession(profileId, wallet, id), SESSION_DAYS);
  return id;
};
