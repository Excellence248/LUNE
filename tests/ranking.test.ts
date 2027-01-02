import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashtagsIn, rank, score, type Candidate, type Taste } from '../server/utils/ranking';

const post = (id: string, over: Partial<Candidate> = {}): Candidate => ({ id, author: id, tags: [], ageHours: 2, likes: 0, replies: 0, reposts: 0, seen: false, mine: false, ...over });
const taste = (over: Partial<Taste> = {}): Taste => ({ authors: new Map(), following: new Set(), tags: new Map(), lessAuthors: new Map(), lessTags: new Map(), ...over });

test('with nothing known, newer and better-liked come first', () => {
  assert.deepEqual(rank([post('old', { ageHours: 48 }), post('new'), post('loved', { likes: 20 })], taste()), ['loved', 'new', 'old']);
});
test('people and topics you react to move up; "show less" moves them down', () => {
  assert.equal(rank([post('a'), post('b')], taste({ authors: new Map([['b', 5]]) }))[0], 'b');
  assert.equal(rank([post('a'), post('b')], taste({ following: new Set(['b']) }))[0], 'b');
  assert.equal(rank([post('a'), post('b', { tags: ['music'] })], taste({ tags: new Map([['music', 3]]) }))[0], 'b');
  assert.equal(rank([post('a', { likes: 3 }), post('b')], taste({ lessAuthors: new Map([['a', 2]]) }))[0], 'b');
});
test('posts already seen sink', () => assert.ok(score(post('a', { seen: true }), taste()) < score(post('a'), taste())));
test('one author can’t fill the top', () => {
  const many = Array.from({ length: 6 }, (_, i) => post(`x${i}`, { author: 'x', likes: 9 }));
  const order = rank([...many, post('y', { likes: 4 }), post('z', { likes: 4 })], taste());
  assert.ok(order.indexOf('y') < 4 && order.indexOf('z') < 5, order.join());
  assert.equal(order.length, 8);
});
test('your own new post is on top', () => assert.equal(rank([post('hot', { likes: 500 }), post('me', { mine: true, ageHours: 0.1 })], taste())[0], 'me'));
test('hashtags are read like the app links them', () => assert.deepEqual(hashtagsIn('Hi #Lune #lune a#b #1x #web_3'), ['lune', 'web_3']));
