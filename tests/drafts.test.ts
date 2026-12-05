import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveDraft, removeDraft } from '../src/lib/drafts';

// A tiny localStorage so the drafts store can run under Node (it is only touched when a function runs).
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
};
(globalThis as Record<string, unknown>).window = { addEventListener() {}, removeEventListener() {} };

const list = (user: string) => JSON.parse(store.get(`lune:drafts:${user}`) ?? '[]') as { id: string; text: string }[];

test('saving puts the newest draft first and trims the text', () => {
  assert.equal(saveDraft('u1', '  first thought  '), true);
  assert.equal(saveDraft('u1', 'second thought'), true);
  assert.deepEqual(list('u1').map(draft => draft.text), ['second thought', 'first thought']);
});

test('empty text is not saved', () => {
  assert.equal(saveDraft('u2', '   '), false);
  assert.equal(list('u2').length, 0);
});

test('saving the same text again does not duplicate it', () => {
  saveDraft('u3', 'same');
  saveDraft('u3', 'same');
  assert.equal(list('u3').length, 1);
});

test('only 30 drafts are kept, dropping the oldest', () => {
  for (let i = 0; i < 35; i++) saveDraft('u4', `draft ${i}`);
  const drafts = list('u4');
  assert.equal(drafts.length, 30);
  assert.equal(drafts[0].text, 'draft 34');
});

test('removing one leaves the rest, and members have separate drafts', () => {
  saveDraft('u5', 'a'); saveDraft('u5', 'b'); saveDraft('u6', 'other member');
  const [newest] = list('u5');
  removeDraft('u5', newest.id);
  assert.deepEqual(list('u5').map(draft => draft.text), ['a']);
  assert.equal(list('u6').length, 1);
});
