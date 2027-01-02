import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Sparkles, X } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { displayNameOf } from '@/lib/names';

interface Leader { rank: number; points: number; id: string; username: string; display_name: string; avatar_url: string }

const KEY = 'lune:featured-dismissed';
const today = () => new Date().toISOString().slice(0, 10);

/**
 * "Featured creator": this week's top member by Moon points, on a glass card at the top of the feed. It is chosen by
 * activity only, never paid for, and can be closed for the day.
 */
const FeaturedCreator = () => {
  const { user } = useWallet();
  const [leader, setLeader] = useState<Leader | null>(null);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === today(); } catch { return false; } });

  useEffect(() => {
    if (hidden) return;
    let active = true;
    api<{ available: boolean; items: Leader[] }>('/api/leaderboard?period=week')
      .then(data => { if (active && data.available && data.items[0]) setLeader(data.items[0]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [hidden]);

  if (hidden || !leader) return null;
  const mine = leader.id === user?.id;
  const name = displayNameOf(leader);
  const close = () => { try { localStorage.setItem(KEY, today()); } catch { /* ignore */ } setHidden(true); };

  return (
    <section aria-label="Featured creator" className="relative mx-4 mt-4 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-lune-500/25 via-lune-900/40 to-fuchsia-500/10 p-5 shadow-[0_20px_50px_-24px_hsl(271_91%_60%/0.7)] md:mx-6">
      {/* A gradient, not a blur: iPhones leave a dark square in a blurred glow where a button sits on it. */}
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 bg-[radial-gradient(closest-side,hsl(271_91%_70%/0.24),transparent)]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-12 right-4 flex h-32 w-32 items-center justify-center rounded-[2rem] bg-gradient-to-br from-lune-300/40 to-lune-600/30 -rotate-12 shadow-[0_10px_40px_-8px_hsl(271_91%_65%/0.6)]"><Crown size={64} className="text-white/80" strokeWidth={1.4} /></div>
      <button type="button" onClick={close} aria-label="Hide for today" className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white"><X size={16} /></button>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-lune-200"><Sparkles size={13} />Featured creator</p>
      <div className="mt-3 flex max-w-[68%] items-center gap-3">
        <Avatar className="h-14 w-14 shrink-0 rounded-2xl ring-2 ring-lune-300/40"><AvatarImage src={leader.avatar_url} className="object-cover" /><AvatarFallback className="rounded-2xl bg-lune-900 text-lg text-lune-200">{name[0]?.toUpperCase()}</AvatarFallback></Avatar>
        <div className="min-w-0"><p className="truncate font-display text-lg font-semibold text-white">{name}</p><p className="truncate text-xs text-white/60">@{leader.username} · top of the week</p></div>
      </div>
      <p className="mt-3 max-w-[68%] text-sm leading-relaxed text-white/70">{mine ? 'That’s you! The most active moon on Lune this week.' : 'The most active moon on Lune this week. See what they’re sharing.'}</p>
      <Link to={mine ? '/profile' : `/profile/${encodeURIComponent(leader.username)}`} className="mt-4 inline-flex h-10 items-center rounded-full border border-lune-300/40 bg-lune-500/30 px-5 text-sm font-semibold text-white hover:bg-lune-500/50">{mine ? 'View my profile' : 'View profile'}</Link>
    </section>
  );
};

export default FeaturedCreator;
