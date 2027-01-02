import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer } from '../../../utils/auth';
import { isUuid } from '../../../utils/calls';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { pushTo } from '../../../utils/push';
import { MAINNET_USDC_MINT, USDC_DECIMALS, checkPayment, newReference, type ParsedTransaction } from '../../../utils/solana-payment';
import { requireNews } from '../../../utils/ready';
import { isWalletAddress } from '../../../utils/wallet';

/*
 * Buying one article for good, in USDC on Solana, to the Lune treasury. The same steps and checks as subscriptions:
 *   { action: 'create', article_id }            -> records a pending order at the article's price; returns where to pay
 *   { action: 'confirm', reference, signature } -> checks the transaction on-chain and, if it paid enough, opens the article
 * Lune keeps its fee and owes the rest to the writer (creator_earnings), paid out by an admin.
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
  await requireNews();
  const body = ((await readBody<{ action?: unknown; article_id?: unknown; reference?: unknown; signature?: unknown }>(event)) ?? {}) as { action?: unknown; article_id?: unknown; reference?: unknown; signature?: unknown };
  const treasury = process.env.TREASURY_ADDRESS ?? '';
  const rpc = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const mint = process.env.USDC_MINT || MAINNET_USDC_MINT;
  if (!treasury) throw new HTTPError('Payments are not configured yet (missing TREASURY_ADDRESS).', { status: 503 });
  // The mint is the coin's identifier, not a wallet: money sent to it could never be recovered.
  if (!isWalletAddress(treasury) || treasury === mint) throw new HTTPError('Payments are misconfigured: TREASURY_ADDRESS must be a wallet address that receives the USDC.', { status: 503 });
  await rateLimit('payment', profile.id);

  if (body.action === 'create') {
    if (!isUuid(body.article_id)) throw new HTTPError('Invalid order.', { status: 400 });
    const reference = newReference();
    try {
      const [order] = await sql`select amount::float as amount from public.create_article_order(${profile.id}, ${body.article_id}, ${reference})`;
      return { reference, treasury, mint, amount: order.amount as number, decimals: USDC_DECIMALS };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23514' || code === '42501') throw new HTTPError((error as Error).message, { status: code === '42501' ? 403 : 400 });
      if (code === 'P0002') throw new HTTPError((error as Error).message, { status: 404 });
      throw error;
    }
  }

  if (body.action === 'confirm') {
    const reference = typeof body.reference === 'string' && BASE58.test(body.reference) ? body.reference : null;
    const signature = typeof body.signature === 'string' && SIGNATURE.test(body.signature) ? body.signature : null;
    if (!reference || !signature) throw new HTTPError('Invalid request.', { status: 400 });
    const [order] = await sql`select article_id, writer_id, amount_usdc, status, created_at from public.article_orders where reference = ${reference} and buyer_id = ${profile.id}`;
    if (!order) throw new HTTPError('Order not found.', { status: 404 });
    if (order.status === 'paid') return { status: 'paid' };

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
      const [paid] = await sql`
        update public.article_orders set status = 'paid', signature = ${signature}, paid_at = now() where reference = ${reference} and buyer_id = ${profile.id} and status = 'pending' returning amount_usdc::float as amount`;
      // Who bought it stays between them and Lune.
      if (paid) await pushTo(order.writer_id as string, { title: 'Someone bought your article', body: `$${(paid.amount as number).toFixed(2)} on Lune`, url: `/articles/${order.article_id}`, tag: `sale:${order.article_id}`, category: 'follows' });
      return { status: 'paid' };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new HTTPError('This transaction was already used.', { status: 400 });
      throw error;
    }
  }

  throw new HTTPError('Unknown action.', { status: 400 });
});
