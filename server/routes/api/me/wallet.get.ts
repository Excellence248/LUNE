import { defineHandler } from 'nitro';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { MAINNET_USDC_MINT } from '../../../utils/solana-payment';

/*
 * Your wallet page: the verified Solana wallet on your account, its SOL and USDC balances (read live from
 * the chain), the tips you sent and received, and your badge purchases. Lune never holds money; this only
 * reads. Balances are null when the chain could not be reached, so the rest of the page still shows.
 */
interface RpcResult<T> { result?: T; error?: unknown }

const rpcCall = async <T>(rpc: string, method: string, params: unknown[]): Promise<T | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as RpcResult<T>;
    return data.error ? null : (data.result ?? null);
  } catch { return null; } finally { clearTimeout(timer); }
};

const balances = async (address: string) => {
  const rpc = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const mint = process.env.USDC_MINT || MAINNET_USDC_MINT;
  const [lamports, tokens] = await Promise.all([
    rpcCall<{ value: number }>(rpc, 'getBalance', [address, { commitment: 'confirmed' }]),
    rpcCall<{ value: { account: { data: { parsed: { info: { tokenAmount: { uiAmountString: string } } } } } }[] }>(
      rpc, 'getTokenAccountsByOwner', [address, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
  ]);
  return {
    sol: lamports ? lamports.value / 1e9 : null,
    usdc: tokens ? tokens.value.reduce((sum, account) => sum + Number(account.account.data.parsed.info.tokenAmount.uiAmountString || 0), 0) : null,
  };
};

export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const { profile } = await requireViewer(event);
  const me = profile.id;
  const [[row], [ready]] = await Promise.all([
    sql`select wallet_address from public.profiles where id = ${me}`,
    sql`select to_regclass('public.tips') is not null as tips`,
  ]);
  const address = (row?.wallet_address as string | null) ?? null;

  const author = (alias: string) => `jsonb_build_object('username', ${alias}.username, 'display_name', ${alias}.display_name, 'avatar_url', ${alias}.avatar_url)`;
  const [chain, totals, tips, purchases] = await Promise.all([
    address ? balances(address) : Promise.resolve({ sol: null, usdc: null }),
    ready?.tips
      ? sql`
          select
            coalesce(sum(amount_usdc) filter (where recipient_id = ${me}), 0)::float as received,
            count(*) filter (where recipient_id = ${me})::int as received_count,
            coalesce(sum(amount_usdc) filter (where sender_id = ${me}), 0)::float as sent,
            count(*) filter (where sender_id = ${me})::int as sent_count
          from public.tips where status = 'paid' and (sender_id = ${me} or recipient_id = ${me})`
      : Promise.resolve([{ received: 0, received_count: 0, sent: 0, sent_count: 0 }]),
    ready?.tips
      ? sql.query(`
          select t.reference, t.amount_usdc::float as amount, t.signature, t.paid_at, t.post_id,
            case when t.sender_id = $1 then 'sent' else 'received' end as direction,
            case when t.sender_id = $1 then ${author('r')} else ${author('s')} end as other
          from public.tips t
          join public.profiles s on s.id = t.sender_id
          join public.profiles r on r.id = t.recipient_id
          where t.status = 'paid' and (t.sender_id = $1 or t.recipient_id = $1)
          order by t.paid_at desc limit 50`, [me])
      : Promise.resolve([]),
    sql`select tier, amount_usdc::float as amount, signature, paid_at from public.crypto_orders where user_id = ${me} and status = 'paid' order by paid_at desc limit 20`,
  ]);
  return { address, ...chain, totals: totals[0], tips, purchases };
});
