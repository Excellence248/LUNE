import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDistanceToNowStrict } from 'date-fns';
import { ArrowDownLeft, ArrowUpRight, BadgeCheck, Copy, ExternalLink, Loader2, RefreshCw, ShieldCheck, Wallet as WalletIcon } from 'lucide-react';
import Layout from '@/components/lune/Layout';
import { EmptyState, PageHeader } from '@/components/lune/Brand';
import { SummarySkeleton } from '@/components/lune/Skeletons';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { getSolanaWallet, useInstalledWallets, walletAction, WALLETS, type WalletName } from '@/lib/solana-wallet';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { copyText } from '@/lib/clipboard';

interface Person { username: string; display_name: string | null; avatar_url: string | null }
interface Tip { reference: string; amount: number; signature: string; paid_at: string; post_id: string | null; direction: 'sent' | 'received'; other: Person }
interface Purchase { tier: 'blue' | 'gold'; amount: number; signature: string; paid_at: string }
interface WalletData {
  address: string | null;
  sol: number | null;
  usdc: number | null;
  totals: { received: number; received_count: number; sent: number; sent_count: number };
  tips: Tip[];
  purchases: Purchase[];
}

const usd = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sol = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: value < 1 ? 4 : 2 });
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const solscan = (kind: 'account' | 'tx', id: string) => `https://solscan.io/${kind}/${id}`;
const ago = (date: string) => `${formatDistanceToNowStrict(new Date(date))} ago`;

/** Phantom / Solflare buttons that link a wallet to an email account. */
const LinkButtons = ({ busy, onLink }: { busy: boolean; onLink: (name: WalletName) => void }) => {
  const installed = useInstalledWallets();
  return (
  <div className="flex flex-wrap gap-2">
    {WALLETS.map(wallet => installed.includes(wallet.name) ? (
      <button key={wallet.name} type="button" disabled={busy} onClick={() => onLink(wallet.name)} className="lune-btn h-10 px-4 text-sm">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <WalletIcon size={15} />}Link {wallet.name}
      </button>
    ) : (
      <a key={wallet.name} href={walletAction(wallet).href} target={walletAction(wallet).newTab ? "_blank" : undefined} rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/15 px-4 text-sm text-white/70 hover:border-lune-400/40 hover:text-white">
        {walletAction(wallet).label}<ExternalLink size={13} />
      </a>
    ))}
  </div>
  );
};

const Wallet = () => {
  const { user, session, loading, linkWallet, connecting } = useWallet();
  const [data, setData] = useState<WalletData | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'all' | 'received' | 'sent'>('all');

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setData(await api<WalletData>('/api/me/wallet'));
      setError('');
    } catch {
      setError('Your wallet could not be loaded. Check your connection and try again.');
    } finally { setRefreshing(false); }
  }, []);

  useEffect(() => { if (user) void load(); }, [user?.id, user?.walletAddress, load]);

  const link = async (name: WalletName | null) => {
    try {
      await linkWallet(name);
      showSuccess(name ? 'Wallet linked. You can now receive tips.' : 'Wallet unlinked.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'The wallet could not be linked. Try again.');
    }
  };

  const copy = async (address: string) => {
    if (await copyText(address)) showSuccess('Address copied');
    else showError('Could not copy the address.');
  };

  if (!user) {
    return (
      <Layout>
        <div className="mx-auto max-w-2xl">
          <PageHeader eyebrow="Wallet" icon={WalletIcon} title="Your wallet" description="Your balances, and the tips you’ve sent and received." />
          <div className="lune-card">{loading ? <p role="status" className="flex items-center justify-center gap-2 py-10 text-white/50"><Loader2 className="h-5 w-5 animate-spin" />Loading…</p> : <EmptyState icon={WalletIcon} title="Log in to see your wallet"><Link to="/signin" className="text-lune-300 hover:underline">Log in</Link> or <Link to="/signup" className="text-lune-300 hover:underline">create an account</Link>.</EmptyState>}</div>
        </div>
      </Layout>
    );
  }

  const canChange = session?.kind === 'email';
  const tips = (data?.tips ?? []).filter(tip => tab === 'all' || tip.direction === tab);

  return (
    <Layout>
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow="Wallet" icon={WalletIcon} title="Your wallet" description="Your balances, and the tips you’ve sent and received."
          actions={data?.address ? (
            <button type="button" onClick={() => void load()} disabled={refreshing} aria-label="Refresh balances" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-white/60 hover:text-white disabled:opacity-50">
              <RefreshCw size={16} className={cn(refreshing && 'animate-spin')} />
            </button>
          ) : undefined} />
        {error && <p role="alert" className="mb-4 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {!data && !error && <SummarySkeleton label="Loading your wallet" />}

        {data && !data.address && (
          <div className="mb-6 rounded-3xl border border-lune-400/25 bg-gradient-to-br from-lune-600/25 via-lune-900/40 to-lune-950/30 p-6">
            <p className="font-display text-xl font-bold text-white">Link a Solana wallet</p>
            <p className="mt-1 mb-4 text-sm text-white/60">Link Phantom or Solflare to receive USDC tips on your posts and see your balance here. Your wallet signs a one-time message. It isn’t a payment and costs nothing.</p>
            <LinkButtons busy={connecting} onLink={name => void link(name)} />
            <p className="mt-3 text-xs text-white/40">On your phone? Open Lune inside the Phantom or Solflare app’s browser.</p>
          </div>
        )}

        {data?.address && (
          <div className="mb-6 overflow-hidden rounded-3xl border border-lune-400/25 bg-gradient-to-br from-lune-600/30 via-lune-900/40 to-lune-950/30 p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-lune-200/80">USDC balance</p>
            <p className="font-display text-4xl font-bold text-white tabular-nums">{data.usdc === null ? '—' : `$${usd(data.usdc)}`}</p>
            <p className="mt-1 text-sm text-white/60 tabular-nums">{data.sol === null ? 'SOL balance unavailable right now' : `${sol(data.sol)} SOL`}</p>
            {data.sol !== null && data.sol < 0.002 && <p className="mt-2 text-xs text-amber-200/80">You need a little SOL (about 0.002) to pay network fees when you send tips.</p>}
            <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-white/[0.07] px-3 py-1.5 font-mono text-white/80">{short(data.address)}</span>
              <button type="button" onClick={() => void copy(data.address!)} aria-label="Copy wallet address" className="flex h-9 w-9 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"><Copy size={15} /></button>
              <a href={solscan('account', data.address)} target="_blank" rel="noopener noreferrer" aria-label="View on Solscan" className="flex h-9 w-9 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"><ExternalLink size={15} /></a>
              {canChange && (
                <span className="ml-auto flex gap-3 text-xs">
                  {WALLETS.filter(wallet => getSolanaWallet(wallet.name)).slice(0, 1).map(wallet => (
                    <button key={wallet.name} type="button" disabled={connecting} onClick={() => void link(wallet.name)} className="text-lune-300 hover:underline disabled:opacity-50">Change wallet</button>
                  ))}
                  <button type="button" disabled={connecting} onClick={() => { if (window.confirm('Unlink this wallet? You won’t be able to receive tips until you link one again.')) void link(null); }} className="text-white/45 hover:text-red-300 disabled:opacity-50">Unlink</button>
                </span>
              )}
            </div>
          </div>
        )}

        {data && (
          <>
            <div className="mb-6 grid grid-cols-2 gap-3">
              <div className="lune-card p-4">
                <p className="flex items-center gap-1.5 text-xs text-white/50"><ArrowDownLeft size={14} className="text-emerald-300" />Tips received</p>
                <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">${usd(data.totals.received)}</p>
                <p className="text-xs text-white/40">{data.totals.received_count} {data.totals.received_count === 1 ? 'tip' : 'tips'}</p>
              </div>
              <div className="lune-card p-4">
                <p className="flex items-center gap-1.5 text-xs text-white/50"><ArrowUpRight size={14} className="text-lune-300" />Tips sent</p>
                <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">${usd(data.totals.sent)}</p>
                <p className="text-xs text-white/40">{data.totals.sent_count} {data.totals.sent_count === 1 ? 'tip' : 'tips'}</p>
              </div>
            </div>

            <div className="lune-card mb-6 overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
                <h2 className="font-semibold text-white">Tips</h2>
                <div className="flex rounded-full border border-white/10 p-0.5 text-xs" role="tablist" aria-label="Show tips">
                  {(['all', 'received', 'sent'] as const).map(option => (
                    <button key={option} type="button" role="tab" aria-selected={tab === option} onClick={() => setTab(option)}
                      className={cn('rounded-full px-3 py-1 capitalize', tab === option ? 'bg-lune-500/30 text-white' : 'text-white/50 hover:text-white')}>{option}</button>
                  ))}
                </div>
              </div>
              {tips.length ? (
                <ul className="divide-y divide-white/[0.05]">
                  {tips.map(tip => (
                    <li key={tip.reference} className="flex items-center gap-3 px-4 py-3">
                      <Link to={`/profile/${encodeURIComponent(tip.other.username)}`} className="shrink-0">
                        <Avatar className="h-10 w-10"><AvatarImage src={tip.other.avatar_url ?? undefined} /><AvatarFallback>{(tip.other.display_name || tip.other.username).slice(0, 1).toUpperCase()}</AvatarFallback></Avatar>
                      </Link>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white/85">
                          {tip.direction === 'received' ? 'From ' : 'To '}
                          <Link to={`/profile/${encodeURIComponent(tip.other.username)}`} className="font-semibold text-white hover:underline">{tip.other.display_name || `@${tip.other.username}`}</Link>
                        </p>
                        <p className="flex items-center gap-2 text-xs text-white/40">
                          {ago(tip.paid_at)}
                          {tip.post_id && <Link to={`/post/${tip.post_id}`} className="text-lune-300 hover:underline">View post</Link>}
                          <a href={solscan('tx', tip.signature)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-white">Receipt<ExternalLink size={10} /></a>
                        </p>
                      </div>
                      <p className={cn('shrink-0 font-semibold tabular-nums', tip.direction === 'received' ? 'text-emerald-300' : 'text-white/80')}>
                        {tip.direction === 'received' ? '+' : '−'}${usd(tip.amount)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-white/45">
                  {tab === 'sent' ? 'Tips you send show up here. Tap the coin on any post to tip its author.' : tab === 'received' ? 'Tips people send you show up here.' : 'No tips yet. Tap the coin on a post to tip its author in USDC.'}
                </p>
              )}
            </div>

            {data.purchases.length > 0 && (
              <div className="lune-card mb-6 overflow-hidden">
                <h2 className="border-b border-white/[0.06] px-4 py-3 font-semibold text-white">Purchases</h2>
                <ul className="divide-y divide-white/[0.05]">
                  {data.purchases.map(purchase => (
                    <li key={purchase.signature} className="flex items-center gap-3 px-4 py-3">
                      <BadgeCheck size={20} className={purchase.tier === 'gold' ? 'text-amber-300' : 'text-sky-300'} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-white/85">{purchase.tier === 'gold' ? 'Gold' : 'Blue'} verification</p>
                        <p className="flex items-center gap-2 text-xs text-white/40">{ago(purchase.paid_at)}<a href={solscan('tx', purchase.signature)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-white">Receipt<ExternalLink size={10} /></a></p>
                      </div>
                      <p className="shrink-0 font-semibold text-white/80 tabular-nums">−${usd(purchase.amount)}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="flex items-start gap-2 px-1 text-xs text-white/40"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-lune-300" />Lune never holds your money. Tips go straight from one wallet to another, and only you can move funds from yours.</p>
          </>
        )}
      </div>
    </Layout>
  );
};

export default Wallet;
