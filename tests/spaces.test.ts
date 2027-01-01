import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPACE_REACTIONS, SPACE_TOPICS, elapsed, spaceIdIn, startsLabel } from '../src/lib/spaces/format';
process.env.DATABASE_URL ??= 'postgresql://u:p@localhost/db';
const server = await import('../server/utils/spaces');

test('the page offers exactly the topics and reactions the server accepts', () => {
  assert.deepEqual(SPACE_TOPICS, server.SPACE_TOPICS);
  assert.deepEqual(SPACE_REACTIONS, server.SPACE_REACTIONS);
});

test('titles are one clean line of at most 80 characters', () => {
  assert.equal(server.spaceTitle('  Hello\n\n there\t you '), 'Hello there you');
  assert.equal(server.spaceTitle('\u0000 \n'), '');
  assert.equal(server.spaceTitle({ title: 'x' }), '');
  assert.equal([...server.spaceTitle('🌙'.repeat(200))].length, 80);
  assert.equal(server.spaceTopic('<b>'), null);
});

test('time live', () => {
  assert.equal(elapsed(-5), '0:00');
  assert.equal(elapsed(247_000), '4:07');
  assert.equal(elapsed(3_847_000), '1:04:07');
});

test('when a planned space starts', () => {
  const now = new Date(2027, 0, 1, 23, 30);
  assert.match(startsLabel(new Date(2027, 0, 1, 23, 50).toISOString(), now), /^Today, /);
  assert.match(startsLabel(new Date(2027, 0, 2, 0, 10).toISOString(), now), /^Tomorrow, /);
  assert.match(startsLabel(new Date(2027, 0, 9, 20, 0).toISOString(), now), /9/);
  assert.equal(startsLabel(new Date(2027, 0, 1, 23, 0).toISOString(), now), 'Starting soon');
});

test('only this site’s own space links are recognised', () => {
  (globalThis as { window?: unknown }).window = { location: { origin: 'https://lune.test' } };
  assert.equal(spaceIdIn('https://lune.test/spaces/ab12-x'), 'ab12-x');
  assert.equal(spaceIdIn('https://evil.test/spaces/ab12'), null);
  assert.equal(spaceIdIn('https://lune.test/spaces'), null);
  assert.equal(spaceIdIn('nope'), null);
});
