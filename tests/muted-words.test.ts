import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mutedMatcher } from '../src/lib/mutedMatcher';

test('a muted word hides posts containing it, in any case', () => {
  const m = mutedMatcher(['airdrop'])!;
  assert.ok(m.test('Free AIRDROP today'));
  assert.ok(m.test('airdrop!'));
});

test('whole words only: muting "ape" leaves "shape" alone', () => {
  const m = mutedMatcher(['ape'])!;
  assert.ok(m.test('an ape appears'));
  assert.ok(!m.test('the shape of things'));
});

test('phrases, hashtags and regex characters are handled literally', () => {
  const m = mutedWords();
  function mutedWords() { return mutedMatcher(['bad take', '#spoilers', 'c++', '(x)'])!; }
  assert.ok(m.test('such a BAD  take'.replace('  ', ' ')));
  assert.ok(m.test('no #Spoilers please'));
  assert.ok(m.test('I like c++ a lot'));
  assert.ok(!m.test('I like c a lot'));
});

test('an empty list matches nothing', () => { assert.equal(mutedMatcher([]), null); });
