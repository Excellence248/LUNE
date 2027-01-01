import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inlineScriptHashes, pagePolicy, securityRules } from '../config/security-headers';
import { authPath, isCrossSiteWrite, isLocalHost } from '../server/utils/requestGuard';

// Which requests may change something, and what the browser is told to refuse.
const write = (headers: Record<string, string>, method = 'POST') => isCrossSiteWrite(method, new Headers({ host: 'lune.app', ...headers }));

test('a write from Lune itself is allowed', () => {
  assert.equal(write({ origin: 'https://lune.app' }), false);
  assert.equal(write({ origin: 'https://lune.app', 'sec-fetch-site': 'same-origin' }), false);
  assert.equal(isCrossSiteWrite('POST', new Headers({ host: 'localhost:8080', origin: 'http://localhost:8080' })), false);
});

test('a write from another site, a subdomain or a sandboxed frame is refused', () => {
  for (const origin of ['https://evil.example', 'https://lune.app.evil.example', 'https://sub.lune.app', 'https://lune.app:8443', 'null', 'garbage', '']) assert.equal(write({ origin }), true, origin);
  for (const method of ['PUT', 'PATCH', 'DELETE', 'delete']) assert.equal(write({ origin: 'https://evil.example' }, method), true, method);
  assert.equal(write({ 'sec-fetch-site': 'cross-site' }), true);
  assert.equal(write({ 'sec-fetch-site': 'same-site' }), true);
});

test('reading, and apps that are not a browser, are unaffected', () => {
  assert.equal(write({ origin: 'https://evil.example' }, 'GET'), false);
  assert.equal(write({}), false);
});

test('every spelling of a sign-in address is counted as the same one, or refused', () => {
  assert.equal(authPath('/api/auth/sign-in/email'), '/sign-in/email');
  assert.equal(authPath('/api/auth//sign-in//email/'), '/sign-in/email');
  assert.equal(authPath('/api/auth/reset-password/AbC_123-x'), '/reset-password/AbC_123-x');
  for (const bad of ['/api/auth/sign-in/%65mail', '/api/auth/../admin', '/api/auth/./sign-in', '/api/auth/', '/api/auth/a\\b']) assert.equal(authPath(bad), null, bad);
});

test('only a developer’s own machine may use cookies without https', () => {
  for (const host of ['localhost', 'localhost:8080', '127.0.0.1:3000']) assert.equal(isLocalHost(host), true, host);
  for (const host of ['lune.app', 'localhost.evil.example', null]) assert.equal(isLocalHost(host), false, String(host));
});

test('the page policy runs the scripts in index.html and no others', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const policy = pagePolicy(html);
  const scripts = /script-src ([^;]*)/.exec(policy)?.[1] ?? '';
  assert.ok(inlineScriptHashes(html).length >= 1);
  assert.ok(!/unsafe-inline|unsafe-eval|https?:|\*/.test(scripts), scripts);
  assert.ok(policy.includes("frame-ancestors 'none'") && policy.includes("object-src 'none'"));
  assert.deepEqual(inlineScriptHashes('<script src="/a.js"></script><script>let a</script>'), [`'sha256-${createHash('sha256').update('let a').digest('base64')}'`]);
  assert.match(securityRules(html)['/api/**'].headers['Content-Security-Policy'], /default-src 'none'.*sandbox/);
});
