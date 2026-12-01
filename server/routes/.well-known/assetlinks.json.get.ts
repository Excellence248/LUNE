import { defineHandler } from 'nitro';

// Digital Asset Links: proves to Android that the Lune app (a Trusted Web Activity built with PWABuilder or
// Bubblewrap) belongs to this site, so it opens full screen without a browser bar.
// Set in Vercel:
//   ANDROID_PACKAGE        the app's package name, e.g. app.lune.twa
//   ANDROID_CERT_SHA256    the signing key's SHA-256 fingerprint(s), comma-separated (AA:BB:…). Add the Play
//                          Store's app-signing key too once the app is on the Play Store.
export default defineHandler(() => {
  const pkg = process.env.ANDROID_PACKAGE?.trim();
  const prints = (process.env.ANDROID_CERT_SHA256 ?? '').split(',').map(print => print.trim().toUpperCase()).filter(print => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(print));
  const body = pkg && prints.length
    ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints } }]
    : [];
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
});
