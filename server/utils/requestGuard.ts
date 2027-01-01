/*
 * Decides whether a request that changes something really came from Lune. Kept free of any server import so it
 * can be tested on its own (tests/security.test.ts).
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const hostOf = (origin: string) => {
  try { return new URL(origin).host; } catch { return null; } // "null" (a sandboxed frame) has no host
};

/**
 * True for a write sent by another website's page. Browsers attach `Origin` to every such request and the page
 * cannot change it, so a member who is signed in to Lune can't be made to post, pay or delete something by a
 * page they happen to visit. The sign-in cookie alone does not stop that when it is SameSite=None.
 * Requests with neither header come from apps and scripts, not from someone else's browser session: allowed.
 */
export const isCrossSiteWrite = (method: string, headers: Headers): boolean => {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  const origin = headers.get('origin');
  if (origin !== null) return hostOf(origin) !== (headers.get('host') ?? '').toLowerCase();
  const site = headers.get('sec-fetch-site');
  return site === 'cross-site' || site === 'same-site';
};

/**
 * The path to forward to the sign-in service, or null if it is not a plain path. "//sign-in/email",
 * "/sign-in/email/" and "/sign-in/%65mail" may all reach the same page there, so they are tidied (or refused)
 * before the rate limits look at them: otherwise a different spelling would skip the limit on password guesses.
 */
export const authPath = (pathname: string): string | null => {
  const path = pathname.replace(/^\/api\/auth/, '').replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return /^(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/.test(path) ? path : null;
};

/** Cookies are sent over https only, except on a developer's own machine, which has no certificate. */
export const isLocalHost = (host: string | null) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host ?? '');
