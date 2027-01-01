import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint, isNoise, scrub } from '../server/utils/scrub';

test('error reports leave out who and what', () => {
  const text = scrub('Failed https://lune.example/messages/sammy?token=abc for me@example.com 11111111-1111-4111-8111-111111111111 postgres://user:pass@db/x 5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', 500);
  for (const secret of ['sammy', 'abc', 'me@example.com', '11111111-1111', 'user:pass', '5eykt4']) assert.ok(!text.includes(secret), `${secret} in ${text}`);
  assert.match(text, /^Failed https:\/\/lune\.example\/messages\/<name>/);
});

test('the same bug is one entry across versions; different bugs are not', () => {
  const at = (file: string, line: number) => `TypeError\n    at go (https://lune.example/assets/${file}.js:${line}:9)`;
  assert.equal(fingerprint('browser', 'Cannot read 12', at('Index-Ab12Cd34', 10)), fingerprint('browser', 'Cannot read 99', at('Index-Zz98Yy76', 22)));
  assert.notEqual(fingerprint('browser', 'Cannot read x', ''), fingerprint('browser', 'Cannot read y', ''));
});

test('a dropped connection or an extension is not an error in Lune', () => {
  assert.ok(isNoise('TypeError: Failed to fetch', ''));
  assert.ok(isNoise('boom', 'at x (chrome-extension://abc/x.js:1:1)'));
  assert.ok(!isNoise('TypeError: x is not a function', 'at y'));
});
