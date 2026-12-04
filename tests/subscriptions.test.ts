import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitPrice } from '../server/utils/split';

// How a subscription payment is divided between Lune and the creator. It must always add up to the price to the
// cent, and round the same way the database does (halves go up).
test('a $7.50 subscription at a 10% fee: $0.75 for Lune, $6.75 for the creator', () => {
  assert.deepEqual(splitPrice(7.5, 10), { feeUsdc: 0.75, creatorUsdc: 6.75 });
});

test('round prices split cleanly', () => {
  assert.deepEqual(splitPrice(5, 10), { feeUsdc: 0.5, creatorUsdc: 4.5 });
  assert.deepEqual(splitPrice(100, 10), { feeUsdc: 10, creatorUsdc: 90 });
  assert.deepEqual(splitPrice(1, 10), { feeUsdc: 0.1, creatorUsdc: 0.9 });
});

test('halves of a cent round up, like the database', () => {
  assert.deepEqual(splitPrice(1.05, 10), { feeUsdc: 0.11, creatorUsdc: 0.94 });
  assert.deepEqual(splitPrice(1.15, 10), { feeUsdc: 0.12, creatorUsdc: 1.03 });
});

test('a different fee, and no fee at all', () => {
  assert.deepEqual(splitPrice(20, 15), { feeUsdc: 3, creatorUsdc: 17 });
  assert.deepEqual(splitPrice(9.99, 0), { feeUsdc: 0, creatorUsdc: 9.99 });
});

test('the two parts always add up to the price, for every price from $1.00 to $100.00', () => {
  for (let cents = 100; cents <= 10000; cents += 1) {
    for (const percent of [5, 10, 12.5, 20]) {
      const { feeUsdc, creatorUsdc } = splitPrice(cents / 100, percent);
      assert.equal(Math.round(feeUsdc * 100) + Math.round(creatorUsdc * 100), cents, `${cents} cents at ${percent}%`);
      assert.ok(creatorUsdc > 0 && feeUsdc >= 0);
    }
  }
});
