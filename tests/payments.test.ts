import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAINNET_USDC_MINT, checkPayment, newReference, type ParsedTransaction } from '../server/utils/solana-payment';

// checkPayment decides whether an on-chain transaction really paid for an order. These cases are the ways
// money handling goes wrong: a failed transaction, someone else's, an old one reused, or too little paid.
const TREASURY = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const MINT = MAINNET_USDC_MINT;
const createdAt = new Date('2026-12-01T12:00:00Z');

const order = (amountUsdc = 5) => ({ reference: newReference(), amountUsdc, createdAt });
const tx = (reference: string, over: Partial<ParsedTransaction> & { pre?: string; post?: string; err?: unknown } = {}): ParsedTransaction => ({
  blockTime: Math.floor(createdAt.getTime() / 1000) + 30,
  meta: {
    err: over.err ?? null,
    preTokenBalances: [{ mint: MINT, owner: TREASURY, uiTokenAmount: { amount: over.pre ?? '1000000' } }],
    postTokenBalances: [{ mint: MINT, owner: TREASURY, uiTokenAmount: { amount: over.post ?? '6000000' } }],
  },
  transaction: { message: { accountKeys: [{ pubkey: 'Payer1111111111111111111111111111111111111' }, { pubkey: reference }] } },
  ...(over.blockTime !== undefined ? { blockTime: over.blockTime } : {}),
});

test('a transaction that carries the reference and pays enough is accepted', () => {
  const o = order(5);
  assert.deepEqual(checkPayment(tx(o.reference), o, TREASURY, MINT), { ok: true, reason: null });
});

test('paying more than the price is fine', () => {
  const o = order(5);
  assert.equal(checkPayment(tx(o.reference, { post: '9000000' }), o, TREASURY, MINT).ok, true);
});

test('a failed transaction is refused', () => {
  const o = order();
  assert.deepEqual(checkPayment(tx(o.reference, { err: { InstructionError: [0, 'Custom'] } }), o, TREASURY, MINT), { ok: false, reason: 'failed' });
});

test('a transaction without this order’s reference is refused (someone else’s payment)', () => {
  const o = order();
  assert.deepEqual(checkPayment(tx(newReference()), o, TREASURY, MINT), { ok: false, reason: 'wrong-order' });
});

test('a transaction from before the order was started is refused (an old payment reused)', () => {
  const o = order();
  const old = Math.floor(createdAt.getTime() / 1000) - 3600;
  assert.deepEqual(checkPayment(tx(o.reference, { blockTime: old }), o, TREASURY, MINT), { ok: false, reason: 'too-old' });
});

test('paying less than the price is refused', () => {
  const o = order(5);
  assert.deepEqual(checkPayment(tx(o.reference, { post: '5990000' }), o, TREASURY, MINT), { ok: false, reason: 'underpaid' });
});

test('money sent to a different wallet does not count', () => {
  const o = order(5);
  assert.deepEqual(checkPayment(tx(o.reference), o, 'SomeoneElse1111111111111111111111111111111', MINT), { ok: false, reason: 'underpaid' });
});

test('a different token does not count', () => {
  const o = order(5);
  assert.deepEqual(checkPayment(tx(o.reference), o, TREASURY, 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'), { ok: false, reason: 'underpaid' });
});

test('references are unique and look like Solana addresses', () => {
  const a = newReference();
  const b = newReference();
  assert.notEqual(a, b);
  assert.match(a, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
});
