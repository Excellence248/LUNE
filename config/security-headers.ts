import { createHash } from 'node:crypto';

/*
 * Security headers for the live site (vite.config.ts adds them to the build; the development server sends none,
 * so hot reload and editor previews keep working).
 *
 * The Content-Security-Policy lists everywhere the site may load things from. To use a new outside service, add
 * its address to the right line here, or the browser will refuse it.
 */

/** The inline <script>s in index.html, by fingerprint, so those exact scripts run and injected ones don't. */
export const inlineScriptHashes = (html: string) =>
  [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(([, code]) => `'sha256-${createHash('sha256').update(code.replace(/\r\n/g, '\n')).digest('base64')}'`);

const MARKET_DATA = ['https://api.coingecko.com', 'https://api.dexscreener.com', 'https://data-api.binance.vision', 'https://api.binance.com'];
const BLOB_STORE = 'https://*.public.blob.vercel-storage.com';

export const pagePolicy = (html: string) => [
  "default-src 'self'",
  `script-src ${["'self'", ...inlineScriptHashes(html)].join(' ')}`,
  // Inline styles are how React, the chat themes and the animations set colours and positions.
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  // Any https picture: link previews and avatars may point to other sites.
  "img-src 'self' data: blob: https:",
  `media-src 'self' data: blob: ${BLOB_STORE}`,
  // vercel.com/api/blob receives large videos straight from the phone.
  `connect-src 'self' data: blob: https://vercel.com ${BLOB_STORE} ${MARKET_DATA.join(' ')}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Nobody can put Lune inside their own page and trick a member into tapping through it.
  "frame-ancestors 'none'",
].join('; ');

const COMMON = {
  'Strict-Transport-Security': 'max-age=63072000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Wallet sign-in may open a window of its own, so those keep working.
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  // Calls, Spaces and voice notes need the camera and microphone; nothing needs the rest.
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=()',
};

/** Route rules: pages get the policy above; /api answers are data or uploads, so nothing in them may ever run. */
export const securityRules = (html: string) => ({
  '/**': { headers: { ...COMMON, 'Content-Security-Policy': pagePolicy(html) } },
  '/api/**': { headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox" } },
});
