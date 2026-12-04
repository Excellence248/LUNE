import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Coins, Eye, Heart, Loader2, MessageCircle, Repeat2, UserPlus } from 'lucide-react';
import Layout from '@/components/lune/Layout';
import { EmptyState, PageHeader } from '@/components/lune/Brand';
import { SummarySkeleton } from '@/components/lune/Skeletons';
import { REACTIONS } from '@/components/lune/Reactions';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

interface Day { day: string; likes: number; replies: number; followers: number }
interface Insights {
  days: number;
  totals: { posts: number; likes: number; replies: number; reposts: number; followers: number; followersTotal: number; tipsUsdc: number; viewsAllTime: number };
  reactions: { kind: string; count: number }[];
  series: Day[];
  topPosts: { id: string; content: string; created_at: string; likes: number; replies: number; reposts: number; views: number }[];
}

const PERIODS = [7, 28, 90] as const;
const number = (value: number) => new Intl.NumberFormat(undefined, { notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value);
const emojiOf = (kind: string) => REACTIONS.find(reaction => reaction.kind === kind)?.emoji ?? '💜';
const nameOf = (kind: string) => REACTIONS.find(reaction => reaction.kind === kind)?.label ?? 'Like';

/** A small bar chart: one bar a day, the tallest fills the height. Readable by screen readers as a summary. */
const Bars = ({ title, values, days, tone }: { title: string; values: number[]; days: string[]; tone: string }) => {
  const max = Math.max(1, ...values);
  const total = values.reduce((sum, value) => sum + value, 0);
  return (
    <div className="lune-card p-4">
      <div className="mb-3 flex items-baseline justify-between"><h3 className="text-sm font-semibold text-white/80">{title}</h3><span className="text-xs text-white/45">{number(total)} total</span></div>
      <div role="img" aria-label={`${title}: ${total} in the last ${values.length} days`} className="flex h-28 items-end gap-[3px]">
        {values.map((value, index) => (
          <span key={days[index]} title={`${days[index]}: ${value}`} className={cn('min-w-[2px] flex-1 rounded-t', tone, value === 0 && 'opacity-25')} style={{ height: `${Math.max(value === 0 ? 3 : 8, (value / max) * 100)}%` }} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-white/35"><span>{days[0]?.slice(5)}</span><span>today</span></div>
    </div>
  );
};

const Stat = ({ icon: Icon, label, value, hint, tone }: { icon: typeof Heart; label: string; value: string; hint?: string; tone: string }) => (
  <div className="lune-card p-4">
    <p className="flex items-center gap-1.5 text-xs text-white/50"><Icon size={14} className={tone} />{label}</p>
    <p className="mt-1 font-display text-2xl font-bold tabular-nums text-white">{value}</p>
    {hint && <p className="text-xs text-white/40">{hint}</p>}
  </div>
);

const InsightsPage = () => {
  const { user, loading } = useWallet();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(28);
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    let active = true;
    setError('');
    api<Insights>(`/api/me/insights?days=${days}`).then(result => { if (active) setData(result); })
      .catch(() => { if (active) setError('Your insights could not be loaded. Check your connection and try again.'); });
    return () => { active = false; };
  }, [user?.id, days]);

  if (!user) {
    return (
      <Layout>
        <div className="mx-auto max-w-2xl">
          <PageHeader eyebrow="Insights" icon={BarChart3} title="How your posts are doing" description="Likes, replies, new followers and tips over time." />
          <div className="lune-card">{loading ? <p role="status" className="flex items-center justify-center gap-2 py-10 text-white/50"><Loader2 className="h-5 w-5 animate-spin" />Loading…</p> : <EmptyState icon={BarChart3} title="Log in to see your insights"><Link to="/signin" className="text-lune-300 hover:underline">Log in</Link> or <Link to="/signup" className="text-lune-300 hover:underline">create an account</Link>.</EmptyState>}</div>
        </div>
      </Layout>
    );
  }

  const shown = data && data.days === days ? data : null;
  const quiet = shown && !shown.totals.likes && !shown.totals.replies && !shown.totals.reposts && !shown.totals.followers && !shown.totals.posts;

  return (
    <Layout>
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow="Insights" icon={BarChart3} title="How your posts are doing" description="What people did with your posts, in the last few days. Your own activity isn’t counted." />
        <div role="radiogroup" aria-label="Time period" className="mb-5 flex w-fit rounded-full border border-white/10 p-0.5 text-sm">
          {PERIODS.map(option => (
            <button key={option} type="button" role="radio" aria-checked={days === option} onClick={() => setDays(option)}
              className={cn('rounded-full px-4 py-1.5 transition-colors', days === option ? 'bg-lune-500/30 text-white' : 'text-white/55 hover:text-white')}>{option} days</button>
          ))}
        </div>
        {error && <p role="alert" className="mb-4 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {!shown && !error && <SummarySkeleton label="Loading your insights" />}

        {shown && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat icon={Heart} label="Likes & reactions" value={number(shown.totals.likes)} tone="text-pink-400" />
              <Stat icon={MessageCircle} label="Replies" value={number(shown.totals.replies)} tone="text-sky-400" />
              <Stat icon={Repeat2} label="Reposts" value={number(shown.totals.reposts)} tone="text-emerald-400" />
              <Stat icon={UserPlus} label="New followers" value={`+${number(shown.totals.followers)}`} hint={`${number(shown.totals.followersTotal)} in total`} tone="text-lune-300" />
              <Stat icon={Coins} label="Tips received" value={`$${shown.totals.tipsUsdc.toFixed(2)}`} hint="USDC" tone="text-amber-300" />
              <Stat icon={Eye} label="Views, all time" value={number(shown.totals.viewsAllTime)} hint={`${shown.totals.posts} ${shown.totals.posts === 1 ? 'post' : 'posts'} in this period`} tone="text-white/60" />
            </div>

            {quiet && <div className="lune-card"><EmptyState icon={BarChart3} title="Nothing yet in this period">Post something, and come back to see how it did.</EmptyState></div>}

            <div className="grid gap-3 sm:grid-cols-2">
              <Bars title="Likes per day" values={shown.series.map(day => day.likes)} days={shown.series.map(day => day.day)} tone="bg-pink-400" />
              <Bars title="New followers per day" values={shown.series.map(day => day.followers)} days={shown.series.map(day => day.day)} tone="bg-lune-400" />
            </div>

            {shown.reactions.length > 0 && (
              <section aria-label="Reactions" className="lune-card p-4">
                <h2 className="mb-3 text-sm font-semibold text-white/80">Reactions</h2>
                <ul className="flex flex-wrap gap-2">
                  {shown.reactions.map(reaction => (
                    <li key={reaction.kind} className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5 text-sm"><span aria-hidden>{emojiOf(reaction.kind)}</span><span className="text-white/70">{nameOf(reaction.kind)}</span><span className="font-semibold tabular-nums text-white">{reaction.count}</span></li>
                  ))}
                </ul>
              </section>
            )}

            {shown.topPosts.length > 0 && (
              <section aria-label="Your best posts" className="lune-card overflow-hidden">
                <h2 className="border-b border-white/[0.06] px-4 py-3 text-sm font-semibold text-white/80">Your best posts</h2>
                <ol className="divide-y divide-white/[0.05]">
                  {shown.topPosts.map((post, index) => (
                    <li key={post.id}>
                      <Link to={`/post/${post.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-white/[0.03]">
                        <span className="mt-0.5 w-5 shrink-0 text-center font-display text-sm font-bold text-lune-300">{index + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 block text-sm text-white/85">{post.content || 'Picture or video post'}</span>
                          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-white/45">
                            <span>{number(post.likes)} likes</span><span>{number(post.replies)} replies</span><span>{number(post.reposts)} reposts</span><span>{number(post.views)} views</span>
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
};

export default InsightsPage;
