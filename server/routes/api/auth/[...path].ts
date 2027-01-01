import { defineHandler } from 'nitro';
import { HTTPError } from 'nitro/h3';
import { getViewer, waitingFor } from '../../../utils/auth';
import { clientIp, rateLimit, type LIMITS } from '../../../utils/limits';
import { authPath } from '../../../utils/requestGuard';

const FORWARD_HEADERS = ['accept', 'content-type', 'cookie', 'origin', 'user-agent'];

// Limits per IP on the Neon Auth calls that create accounts, try passwords or send email.
const LIMITED: Record<string, keyof typeof LIMITS> = {
  '/sign-up/email': 'signUp',
  '/sign-in/email': 'signIn',
  '/send-verification-email': 'authEmail',
  '/request-password-reset': 'authEmail',
  '/reset-password': 'signIn',
  '/change-password': 'signIn',
  '/email-otp/send-verification-otp': 'authEmail',
  '/forget-password/email-otp': 'authEmail',
  '/email-otp/verify-email': 'signIn',
  '/email-otp/reset-password': 'signIn',
};

// What a person can do before they have given their second step: sign in, sign out, and get back into their account.
// Everything else (changing the password, ending other sessions…) waits for it.
const BEFORE_SECOND_STEP = /^\/(?:get-session|sign-in\/.+|sign-up\/.+|sign-out|send-verification-email|verify-email|request-password-reset|reset-password(?:\/.+)?|email-otp\/(?:send-verification-otp|check-verification-otp|verify-email|reset-password|request-password-reset)|forget-password(?:\/.+)?|callback\/.+|error|ok)$/;

// Same-origin proxy to Neon Auth, so its session cookie is first-party and httpOnly on this site.
export default defineHandler(async (event) => {
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!base) throw new HTTPError('Sign-in is not configured', { status: 503 });
  const { method, headers } = event.req;
  // Writes from other sites were already refused by server/middleware/guard.ts.
  const path = authPath(event.url.pathname);
  if (!path) throw new HTTPError('Not found', { status: 404 });
  if (method === 'POST' && LIMITED[path]) await rateLimit(LIMITED[path], clientIp(event));
  if (!BEFORE_SECOND_STEP.test(path) && !(await getViewer(event)) && waitingFor(event)) throw new HTTPError('Enter your sign-in code to continue', { status: 401 });
  const forward = new Headers();
  for (const name of FORWARD_HEADERS) {
    const value = headers.get(name);
    if (value) forward.set(name, value);
  }
  const upstream = await fetch(`${base}${path}${event.url.search}`, {
    method,
    headers: forward,
    body: method === 'GET' || method === 'HEAD' ? undefined : await event.req.arrayBuffer(),
    redirect: 'manual',
  });
  const reply = new Headers();
  for (const name of ['content-type', 'cache-control', 'location']) {
    const value = upstream.headers.get(name);
    if (value) reply.set(name, value);
  }
  // Drop Domain so the cookie belongs to this site rather than Neon's.
  for (const cookie of upstream.headers.getSetCookie()) reply.append('set-cookie', cookie.replace(/;\s*domain=[^;]*/gi, ''));
  return new Response(upstream.body, { status: upstream.status, headers: reply });
});
