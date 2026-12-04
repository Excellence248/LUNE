import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Crown, Loader2, Lock } from 'lucide-react';
import Layout from '@/components/lune/Layout';
import { EmptyState, PageHeader } from '@/components/lune/Brand';
import { SummarySkeleton } from '@/components/lune/Skeletons';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { forgetMyPlan } from '@/lib/creatorPlan';
import { displayNameOf } from '@/lib/names';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';

interface CreatorData {
  available: boolean;
  rules?: { minFollowers: number; minLikes: number; feePercent: number; minPrice: number; maxPrice: number; periodDays: number };
  progress?: { followers: number; likes: number; eligible: boolean };
  hasWallet?: boolean;
  plan?: { price: number; active: boolean } | null;
  earnings?: { earned: number; fee: number; paid_out: number; owed: number; subscribers: number };
  payouts?: { amount: number; signature: string | null; note: string; paid_at: string }[];
  subscribers?: { username: string; display_name: string; avatar_url: string; expires_at: string }[];
}

const money = (value: number) => `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** What a price turns into for the creator, rounded to the cent the same way the server does. */
const share = (price: number, feePercent: number) => {
  const cents = Math.round(price * 100);
  const fee = Math.round((cents * feePercent) / 100);
  return { fee: fee / 100, yours: (cents - fee) / 100 };
};

const Bar = ({ label, value, goal }: { label: string; value: number; goal: number }) => {
  const percent = Math.min(100, Math.round((value / goal) * 100));
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm"><span className="text-white/70">{label}</span><span className="tabular-nums text-white/55">{value.toLocaleString()} / {goal.toLocaleString()}</span></div>
      <div role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={goal} aria-label={label} className="h-2.5 overflow-hidden rounded-full bg-white/10">
        <div className={cn('h-full rounded-full', percent >= 100 ? 'bg-emerald-400' : 'bg-lune-400')} style={{ width: `${Math.max(percent, value > 0 ? 3 : 0)}%` }} />
      </div>
    </div>
  );
};

const Creator = () => {
  const { user, loading } = useWallet();
  const [data, setData] = useState<CreatorData | null>(null);
  const [error, setError] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<CreatorData>('/api/me/creator');
      setData(result);
      setPrice(previous => previous || (result.plan ? String(result.plan.price) : '5'));
      setError('');
    } catch { setError('Your plan could not be loaded. Check your connection and try again.'); }
  }, []);
  useEffect(() => { if (user) void load(); }, [user?.id, load]);

  const save = async (active: boolean, message: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api<CreatorData>('/api/me/creator', { method: 'POST', body: { active, price: Number(price) } });
      forgetMyPlan();
      setData(result);
      showSuccess(message);
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : 'That could not be saved. Try again.');
    } finally { setBusy(false); }
  };

  if (!user) {
    return (
      <Layout>
        <div className="mx-auto max-w-2xl">
          <PageHeader eyebrow="Creator" icon={Crown} title="Subscription plan" description="Earn from the people who love your posts." />
          <div className="lune-card">{loading ? <p role="status" className="flex items-center justify-center gap-2 py-10 text-white/50"><Loader2 className="h-5 w-5 animate-spin" />Loading…</p> : <EmptyState icon={Crown} title="Log in to see your plan"><Link to="/signin" className="text-lune-300 hover:underline">Log in</Link> or <Link to="/signup" className="text-lune-300 hover:underline">create an account</Link>.</EmptyState>}</div>
        </div>
      </Layout>
    );
  }

  const rules = data?.rules;
  const value = Math.round(Number(price) * 100) / 100;
  const priceOk = !!rules && Number.isFinite(value) && value >= rules.minPrice && value <= rules.maxPrice;
  const split = priceOk && rules ? share(value, rules.feePercent) : null;
  const eligible = !!data?.progress?.eligible;
  const plan = data?.plan;

  return (
    <Layout>
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow="Creator" icon={Crown} title="Subscription plan" description="Let the people who love your posts support you every month, and share posts only they can read." />
        {error && <p role="alert" className="mb-4 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {!data && !error && <SummarySkeleton label="Loading your plan" />}
        {data && !data.available && <div className="lune-card"><EmptyState icon={Crown} title="Subscriptions are being set up">Please check back soon.</EmptyState></div>}

        {data?.available && rules && data.progress && (
          <div className="space-y-6">
            {!plan && (
              <section className="lune-card space-y-4 p-5" aria-label="Unlock subscriptions">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">{eligible ? 'You’ve unlocked subscriptions 🎉' : 'Unlock subscriptions'}</h2>
                  <p className="mt-1 text-sm text-white/55">{eligible ? 'You can now offer a monthly plan. It’s your choice: nothing happens until you switch it on.' : `Reach ${rules.minFollowers.toLocaleString()} followers and ${rules.minLikes.toLocaleString()} likes on your posts to offer a monthly plan.`}</p>
                </div>
                <Bar label="Followers" value={data.progress.followers} goal={rules.minFollowers} />
                <Bar label="Likes on your posts" value={data.progress.likes} goal={rules.minLikes} />
              </section>
            )}

            {(eligible || plan) && (
              <section className="lune-card space-y-4 p-5" aria-label="Your plan">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">Your plan</h2>
                    <p className="mt-1 text-sm text-white/55">{plan?.active ? `Switched on at ${money(plan.price)} a month. Subscribers pay for ${rules.periodDays} days at a time.` : plan ? 'Paused. No new subscribers can join, and current ones keep what they paid for.' : 'Choose a monthly price. You can change it or pause it whenever you like.'}</p>
                  </div>
                  {plan?.active && <span className="flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/40 px-2.5 py-1 text-xs font-semibold text-emerald-300"><Check size={13} />On</span>}
                </div>
                <label className="block text-sm text-white/70">Price per month (USDC)
                  <input inputMode="decimal" value={price} disabled={busy} onChange={event => setPrice(event.target.value.replace(/[^0-9.]/g, '').slice(0, 6))} aria-describedby="price-note"
                    className="lune-input mt-1.5 h-11 w-40 rounded-xl px-4 text-base tabular-nums" />
                </label>
                <p id="price-note" className={cn('text-sm', priceOk || !price ? 'text-white/50' : 'text-red-300')}>
                  {priceOk && split ? `Each month you’d keep ${money(split.yours)}: Lune takes ${rules.feePercent}% (${money(split.fee)}) to run the app.` : `Choose a price from ${money(rules.minPrice)} to ${money(rules.maxPrice)}.`}
                </p>
                {!data.hasWallet && <p className="rounded-xl border border-amber-300/25 bg-amber-300/10 p-3 text-sm text-amber-100">To be paid you need a linked Solana wallet. <Link to="/wallet" className="font-semibold underline">Link one on the Wallet page</Link>.</p>}
                <div className="flex flex-wrap gap-2">
                  {plan?.active ? (
                    <>
                      <Button type="button" disabled={busy || !priceOk || value === plan.price} onClick={() => void save(true, 'Price updated.')} className="lune-btn rounded-full">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Update price</Button>
                      <Button type="button" variant="outline" disabled={busy} onClick={() => void save(false, 'Plan paused. New subscribers can’t join until you switch it back on.')} className="rounded-full border-white/15 bg-transparent">Pause plan</Button>
                    </>
                  ) : (
                    <Button type="button" disabled={busy || !priceOk || !data.hasWallet} onClick={() => void save(true, 'Your plan is on. Fans can subscribe from your profile.')} className="lune-btn rounded-full">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{plan ? 'Switch back on' : 'Switch on my plan'}</Button>
                  )}
                </div>
                <p className="flex items-start gap-2 text-xs text-white/45"><Lock size={13} className="mt-0.5 shrink-0" />With a plan on, the lock button appears when you write a post, so you can share posts only your subscribers can read.</p>
              </section>
            )}

            {data.earnings && (plan || data.earnings.earned > 0) && (
              <section aria-label="Earnings" className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[['Subscribers now', String(data.earnings.subscribers)], ['Earned', money(data.earnings.earned)], ['Paid to you', money(data.earnings.paid_out)], ['Waiting to be paid', money(data.earnings.owed)]].map(([label, amount]) => (
                    <div key={label} className="lune-card p-4"><p className="text-xs text-white/50">{label}</p><p className="mt-1 font-display text-xl font-bold tabular-nums text-white">{amount}</p></div>
                  ))}
                </div>
                <p className="px-1 text-xs text-white/45">Lune sends payouts to your linked wallet by hand, so it can take a little while. Earnings are after Lune’s {rules.feePercent}%.</p>
                {data.payouts && data.payouts.length > 0 && (
                  <ul className="lune-card divide-y divide-white/[0.05] overflow-hidden" aria-label="Payouts">
                    {data.payouts.map(payout => (
                      <li key={`${payout.paid_at}-${payout.amount}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                        <span className="text-white/70">{day(payout.paid_at)}{payout.note ? ` · ${payout.note}` : ''}</span>
                        <span className="flex items-center gap-3"><span className="font-semibold tabular-nums text-emerald-300">+{money(payout.amount)}</span>{payout.signature && <a href={`https://solscan.io/tx/${payout.signature}`} target="_blank" rel="noopener noreferrer" className="text-xs text-white/45 hover:text-white">Receipt</a>}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {data.subscribers && data.subscribers.length > 0 && (
              <section aria-label="Your subscribers" className="lune-card overflow-hidden">
                <h2 className="border-b border-white/[0.06] px-4 py-3 text-sm font-semibold text-white/80">Your subscribers</h2>
                <ul className="divide-y divide-white/[0.05]">
                  {data.subscribers.map(person => (
                    <li key={person.username}>
                      <Link to={`/profile/${encodeURIComponent(person.username)}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]">
                        <Avatar className="h-9 w-9"><AvatarImage src={person.avatar_url} className="object-cover" /><AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 text-sm text-snow">{displayNameOf(person)[0]?.toUpperCase()}</AvatarFallback></Avatar>
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-white">{displayNameOf(person)}</span><span className="block truncate text-xs text-white/45">@{person.username}</span></span>
                        <span className="shrink-0 text-xs text-white/45">until {day(person.expires_at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
};

export default Creator;
