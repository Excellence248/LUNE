import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer } from '../../utils/auth';
import { isUuid } from '../../utils/calls';
import { sql } from '../../utils/db';
import { rateLimit } from '../../utils/limits';
import { nameOf, pushTo } from '../../utils/push';
import { MAINNET_USDC_MINT, USDC_DECIMALS, checkPayment, newReference, type ParsedTransaction } from '../../utils/solana-payment';
import { subscriptionsReady } from '../../utils/subscriptions';
import { isWalletAddress } from '../../utils/wallet';

/*
 * Paying for 30 days of a creator's subscription, in USDC on Solana, to the Lune treasury.
 *   { action: 'create', creator_id }            -> records a pending order at the creator's price; returns where to pay
 *   { action: 'confirm', reference, signature } -> checks the transaction on-chain and, if it paid the treasury enough,
 *                                                 marks the order paid and gives (or extends) the subscription
 * Lune keeps its fee and owes the rest to the creator; an admin pays creators out. Server env: TREASURY_ADDRESS
 * (required), SOLANA_RPC_URL, USDC_MINT. Same checks as the badge payments.
 */
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,100}$/;
const REASONS = {
  failed: 'That transaction failed on-chain.',
  'wrong-order': 'The transaction does not belong to this order.',
  'too-old': 'That transaction happened before this order was created.',
  underpaid: 'The payment was smaller than the price.',
} as const;

export default defineHandler(async (event) => {
  const { profile } = await requireAdultViewer(event);
  if (!(await subscriptionsReady())) throw new HTTPError('Subscriptions aren’t available yet. Please try again soon.', { status: 503 });
  const body = ((await readBody<{ action?: unknown; creator_id?: unknown; reference?: unknown; signature?: unknown }>(event)) ?? {}) as { action?: unknown; creator_id?: unknown; reference?: unknown; signature?: unknown };
  const treasury = process.env.TREASURY_ADDRESS ?? '';
  const rpc = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const mint = process.env.USDC_MINT || MAINNET_USDC_MINT;
  if (!treasury) throw new HTTPError('Payments are not configured yet (missing TREASURY_ADDRESS).', { status: 503 });
  // The mint is the coin's identifier, not a wallet: money sent to it could never be recovered.
  if (!isWalletAddress(treasury) || treasury === mint) throw new HTTPError('Payments are misconfigured: TREASURY_ADDRESS must be a wallet address that receives the USDC.', { status: 503 });
  await rateLimit('payment', profile.id);

  if (body.action === 'create') {
    if (!isUuid(body.creator_id)) throw new HTTPError('Invalid order.', { status: 400 });
    const reference = newReference();
    try {
      const [order] = await sql`select amount::float as amount from public.create_subscription_order(${profile.id}, ${body.creator_id}, ${reference})`;
      return { reference, treasury, mint, amount: order.amount as number, decimals: USDC_DECIMALS };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23514' || code === '42501') throw new HTTPError((error as Error).message, { status: code === '42501' ? 403 : 400 });
      if (code === '23503') throw new HTTPError('That member no longer exists.', { status: 404 });
      throw error;
    }
  }

  if (body.action === 'confirm') {
    const reference = typeof body.reference === 'string' && BASE58.test(body.reference) ? body.reference : null;
    const signature = typeof body.signature === 'string' && SIGNATURE.test(body.signature) ? body.signature : null;
    if (!reference || !signature) throw new HTTPError('Invalid request.', { status: 400 });
    const [order] = await sql`select reference, creator_id, amount_usdc, status, created_at from public.subscription_orders where reference = ${reference} and subscriber_id = ${profile.id}`;
    if (!order) throw new HTTPError('Order not found.', { status: 404 });
    if (order.status === 'paid') {
      const [sub] = await sql`select expires_at from public.subscriptions where subscriber_id = ${profile.id} and creator_id = ${order.creator_id}`;
      return { status: 'paid', expires_at: sub?.expires_at ?? null };
    }

    let result: ParsedTransaction | null | undefined;
    try {
      const res = await fetch(rpc, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }] }),
      });
      if (!res.ok) throw new Error(`RPC ${res.status}`);
      result = ((await res.json()) as { result?: ParsedTransaction | null }).result;
    } catch {
      throw new HTTPError('The Solana network is busy. Your payment is safe: try confirming again in a moment.', { status: 503 });
    }
    if (!result) return { status: 'pending' }; // not visible yet; the browser retries

    const verdict = checkPayment(result, { reference, amountUsdc: Number(order.amount_usdc), createdAt: new Date(order.created_at as string) }, treasury, mint);
    if (!verdict.ok && verdict.reason) throw new HTTPError(REASONS[verdict.reason], { status: 400 });

    try {
      const [row] = await sql`select public.confirm_subscription_order(${reference}, ${profile.id}, ${signature}) as expires_at`;
      // Tell the creator, quietly: the money is theirs once an admin pays out.
      const { name } = await nameOf(profile.id);
      await pushTo(order.creator_id as string, { title: `${name} subscribed to you`, body: 'Thank you for creating on Lune', url: '/creator', tag: `sub:${profile.id}`, category: 'follows' });
      return { status: 'paid', expires_at: row.expires_at };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23505') throw new HTTPError('This transaction was already used.', { status: 400 });
      if (code === 'P0002') return { status: 'paid' }; // a parallel confirm got there first
      throw error;
    }
  }

  throw new HTTPError('Unknown action.', { status: 400 });
});
