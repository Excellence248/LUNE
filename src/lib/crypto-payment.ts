import { api } from '@/lib/api';
import { getSolanaWallet, isMobileBrowser, walletErrorMessage, type WalletName } from '@/lib/solana-wallet';
import type { BadgeTier } from '@/lib/badges';

/** Payments talk to the chain through Lune's own server: public RPC endpoints often refuse requests made straight from a web page. */
const rpcUrl = () => `${window.location.origin}/api/solana/rpc`;

/** Where a payment goes: made by the server, which also checks it on-chain afterwards. */
interface Destination { reference: string; recipient: string; mint: string; amount: number; decimals: number }
export type PaymentStep = 'connecting' | 'preparing' | 'signing' | 'confirming';

/**
 * Sends USDC from the member's Phantom/Solflare wallet to `recipient`, carrying the server's reference so
 * the payment can be traced, then keeps asking the server to confirm it on-chain until it does.
 */
const sendUsdc = async (
  walletName: WalletName,
  onStep: (step: PaymentStep) => void,
  create: () => Promise<Destination>,
  confirm: (reference: string, signature: string) => Promise<{ status: string }>,
) => {
  const wallet = getSolanaWallet(walletName);
  if (!wallet) throw new Error(isMobileBrowser() ? `${walletName} wasn’t found in this browser. Open Lune inside the ${walletName} app’s browser (menu → Browser), then pay from there.` : `${walletName} wasn’t found. Install it, reload this page, or try the other wallet.`);

  // Loaded on demand: these libraries are large and only needed at checkout.
  const [{ Connection, PublicKey, Transaction }, spl] = await Promise.all([import('@solana/web3.js'), import('@solana/spl-token')]);

  onStep('connecting');
  try {
    if (!wallet.publicKey) await wallet.connect();
  } catch (cause) { throw new Error(walletErrorMessage(cause)); }
  if (!wallet.publicKey) throw new Error('Wallet connection was cancelled.');
  const payer = new PublicKey(wallet.publicKey.toBase58());

  onStep('preparing');
  const order = await create();
  const reference = new PublicKey(order.reference);
  const mint = new PublicKey(order.mint);
  const recipient = new PublicKey(order.recipient);
  if (recipient.equals(payer)) throw new Error('That’s your own wallet.');
  const connection = new Connection(rpcUrl(), 'confirmed');

  const units = BigInt(Math.round(order.amount * 10 ** order.decimals));
  const from = spl.getAssociatedTokenAddressSync(mint, payer);
  const to = spl.getAssociatedTokenAddressSync(mint, recipient, true);
  const balance = await connection.getTokenAccountBalance(from).catch(() => null);
  if (!balance || BigInt(balance.value.amount) < units) throw new Error(`Your wallet needs at least ${order.amount} USDC (plus a little SOL for network fees).`);

  const transfer = spl.createTransferCheckedInstruction(from, mint, to, payer, units, order.decimals);
  // The reference key ties this transfer to the order; it is read-only and signs nothing.
  transfer.keys.push({ pubkey: reference, isSigner: false, isWritable: false });
  const tx = new Transaction().add(spl.createAssociatedTokenAccountIdempotentInstruction(payer, to, recipient, mint), transfer);
  tx.feePayer = payer;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;

  onStep('signing');
  if (!wallet.signTransaction) throw new Error(`${walletName} can’t sign payments here. Update the wallet and try again.`);
  let signature: string;
  try {
    const signed = await wallet.signTransaction(tx);
    signature = await connection.sendRawTransaction(signed.serialize());
  } catch (cause) { throw new Error(walletErrorMessage(cause)); }

  onStep('confirming');
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(r => setTimeout(r, 2000));
    const result = await confirm(reference.toBase58(), signature);
    if (result.status === 'paid') return result;
  }
  throw new Error(`Your payment was sent but is still confirming. It will be applied automatically – keep this transaction ID: ${signature}`);
};

/** Pays for a badge in USDC, to the Lune treasury. */
export const payWithUsdc = (tier: BadgeTier, walletName: WalletName, onStep: (step: PaymentStep) => void) =>
  sendUsdc(walletName, onStep,
    async () => {
      const order = await api<{ reference: string; treasury: string; mint: string; amount: number; decimals: number }>('/api/payments', { method: 'POST', body: { action: 'create', tier } });
      return { ...order, recipient: order.treasury };
    },
    (reference, signature) => api<{ status: 'paid' | 'pending'; tier?: BadgeTier; expires_at?: string | null }>('/api/payments', { method: 'POST', body: { action: 'confirm', reference, signature } }),
  ) as Promise<{ status: 'paid'; tier?: BadgeTier; expires_at?: string | null }>;

/** Pays 30 days of a creator's subscription in USDC (to Lune, which keeps its fee and pays the creator). */
export const subscribeTo = (creatorId: string, walletName: WalletName, onStep: (step: PaymentStep) => void) =>
  sendUsdc(walletName, onStep,
    async () => {
      const order = await api<{ reference: string; treasury: string; mint: string; amount: number; decimals: number }>('/api/subscriptions', { method: 'POST', body: { action: 'create', creator_id: creatorId } });
      return { ...order, recipient: order.treasury };
    },
    (reference, signature) => api<{ status: 'paid' | 'pending'; expires_at?: string | null }>('/api/subscriptions', { method: 'POST', body: { action: 'confirm', reference, signature } }),
  ) as Promise<{ status: 'paid'; expires_at?: string | null }>;

/** Buys one article for good, in USDC (to Lune, which keeps its fee and pays the writer). */
export const buyArticle = (articleId: string, walletName: WalletName, onStep: (step: PaymentStep) => void) =>
  sendUsdc(walletName, onStep,
    async () => {
      const order = await api<{ reference: string; treasury: string; mint: string; amount: number; decimals: number }>('/api/articles/orders', { method: 'POST', body: { action: 'create', article_id: articleId } });
      return { ...order, recipient: order.treasury };
    },
    (reference, signature) => api<{ status: 'paid' | 'pending' }>('/api/articles/orders', { method: 'POST', body: { action: 'confirm', reference, signature } }),
  );

/** Tips a post's author in USDC, straight to their own wallet. */
export const tipPost = (postId: string, amount: number, walletName: WalletName, onStep: (step: PaymentStep) => void) =>
  sendUsdc(walletName, onStep,
    () => api<Destination>('/api/tips', { method: 'POST', body: { action: 'create', post_id: postId, amount } }),
    (reference, signature) => api<{ status: 'paid' | 'pending' }>('/api/tips', { method: 'POST', body: { action: 'confirm', reference, signature } }),
  );
