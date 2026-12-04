import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { rateLimit } from '../../../utils/limits';

/*
 * A narrow pass-through to Lune's Solana RPC, for paying from the browser. Public RPC endpoints often refuse
 * requests that come straight from web pages, which made checkout fail for some members; going through the
 * server avoids that and lets Lune use its own provider (SOLANA_RPC_URL). Only the few calls a USDC payment
 * needs are allowed, and only for signed-in members, so this can't be used as a free general-purpose node.
 */
const ALLOWED = new Set([
  'getLatestBlockhash', 'getTokenAccountBalance', 'getAccountInfo', 'getBalance',
  'sendTransaction', 'simulateTransaction', 'getSignatureStatuses', 'isBlockhashValid', 'getBlockHeight',
]);

interface Call { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown }

export default defineHandler(async (event) => {
  const { profile } = await requireViewer(event);
  const body = (await readBody<Call | Call[]>(event)) as Call | Call[] | null;
  const calls = Array.isArray(body) ? body : body ? [body] : [];
  if (!calls.length || calls.length > 5) throw new HTTPError('Invalid request.', { status: 400 });
  for (const call of calls) {
    if (typeof call?.method !== 'string' || !ALLOWED.has(call.method)) throw new HTTPError('That call isn’t available.', { status: 403 });
    if (call.params !== undefined && !Array.isArray(call.params)) throw new HTTPError('Invalid request.', { status: 400 });
  }
  await rateLimit('solanaRpc', profile.id);

  const clean = calls.map(call => ({ jsonrpc: '2.0', id: call.id ?? 1, method: call.method, params: call.params ?? [] }));
  const rpc = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(rpc, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify(Array.isArray(body) ? clean : clean[0]),
    });
    event.res.headers.set('Cache-Control', 'no-store');
    event.res.headers.set('Content-Type', 'application/json');
    return await res.text();
  } catch {
    throw new HTTPError('The Solana network didn’t answer. Try again in a moment.', { status: 502 });
  } finally { clearTimeout(timer); }
});
