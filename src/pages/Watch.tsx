import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Heart, Loader2, MessageCircle, Play, Share2, Volume2, VolumeX } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { sharePost } from '@/components/lune/ShareToChat';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { useSocial, type Post } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { tap } from '@/lib/haptics';
import { displayNameOf } from '@/lib/names';
import { cn } from '@/lib/utils';
import { showError } from '@/utils/toast';

const compact = (value: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);

/** A round glass button in the action column. */
const RailButton = ({ label, count, active, onClick, children }: { label: string; count?: number; active?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} className="flex flex-col items-center gap-1 text-white">
    <span className={cn('flex h-12 w-12 items-center justify-center rounded-full bg-black/35 ring-1 ring-white/15 backdrop-blur-md transition-transform active:scale-90', active && 'bg-lune-500/70')}>{children}</span>
    {count !== undefined && <span className="text-xs font-semibold drop-shadow">{compact(count)}</span>}
  </button>
);

interface CardProps { post: Post; near: boolean; active: boolean; muted: boolean; onToggleMute: () => void; onLike: (post: Post) => void }

/** One video, full screen: it plays while it is the one on screen and pauses when you scroll on. */
const WatchCard = ({ post, near, active, muted, onToggleMute, onLike }: CardProps) => {
  const navigate = useNavigate();
  const { user } = useWallet();
  const { isFollowing, followUser } = useSocial();
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(false);
  const mine = !!user && post.likes?.some(like => like.user_id === user.id);
  const author = post.profiles;
  const name = author ? displayNameOf(author) : 'Someone';

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (active && !paused) void element.play().catch(() => undefined);
    else element.pause();
    if (!active) { element.currentTime = 0; setPaused(false); }
  }, [active, paused, near]);

  const togglePlay = () => setPaused(value => !value);

  return (
    <section aria-label={`Video by ${name}`} className="relative h-[100dvh] w-full snap-start snap-always overflow-hidden bg-black">
      {near && post.video_url && (
        <video ref={video} src={post.video_url} loop playsInline muted={muted} preload={active ? 'auto' : 'metadata'} onClick={togglePlay} className="absolute inset-0 h-full w-full object-contain" aria-label="Video" />
      )}
      {paused && active && <button type="button" onClick={togglePlay} aria-label="Play" className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur"><Play size={34} fill="currentColor" /></button>}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

      <div className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-3 z-10 flex flex-col items-center gap-5">
        <RailButton label={mine ? 'Remove your like' : 'Like'} count={post.likes?.length ?? 0} active={mine} onClick={() => onLike(post)}><Heart size={24} className={cn(mine && 'fill-current')} /></RailButton>
        <RailButton label="Replies" count={post.reply_count ?? post.replies?.length ?? 0} onClick={() => navigate(`/post/${post.id}`)}><MessageCircle size={24} /></RailButton>
        <RailButton label="Share" onClick={() => void sharePost(post.id, post.content)}><Share2 size={22} /></RailButton>
        <RailButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={onToggleMute}>{muted ? <VolumeX size={22} /> : <Volume2 size={22} />}</RailButton>
      </div>

      <div className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-4 right-20 z-10 text-white">
        <div className="flex items-center gap-3">
          <Link to={author ? `/profile/${encodeURIComponent(author.username)}` : '/'} aria-label={`${name}'s profile`}>
            <Avatar className="h-11 w-11 ring-2 ring-white/30"><AvatarImage src={author?.avatar_url} className="object-cover" /><AvatarFallback className="bg-lune-800 text-sm text-lune-100">{name[0]?.toUpperCase()}</AvatarFallback></Avatar>
          </Link>
          <div className="min-w-0 leading-tight">
            <p className="flex items-center gap-1 truncate font-display text-[15px] font-semibold drop-shadow">{name}<VerifiedBadge username={author?.username} /></p>
            {author && <p className="truncate text-xs text-white/70">@{author.username}</p>}
          </div>
          {user && author && user.id !== post.user_id && !isFollowing(post.user_id) && (
            <button type="button" onClick={() => void followUser(post.user_id).catch(() => showError('That follow could not be saved.'))} className="ml-1 rounded-full border border-white/60 px-3 py-1 text-xs font-semibold text-white">Follow</button>
          )}
        </div>
        {post.content && (
          <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} className="mt-2 block w-full text-left">
            <span className={cn('block whitespace-pre-wrap break-words text-sm leading-relaxed text-white/90 drop-shadow', !open && 'line-clamp-2')}>{post.content}</span>
          </button>
        )}
      </div>
    </section>
  );
};

/**
 * Watch: video posts one at a time, full screen. Swipe up for the next, tap to pause, and like, reply, share or
 * follow without leaving. Only the video on screen (and its neighbours) is loaded.
 */
const Watch = () => {
  const navigate = useNavigate();
  const { user } = useWallet();
  const [items, setItems] = useState<Post[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const loadingMore = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(async (before?: string) => {
    if (loadingMore.current) return;
    loadingMore.current = true;
    try {
      const data = await api<{ items: Post[]; hasMore: boolean }>(`/api/watch${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      setItems(previous => [...previous, ...data.items.filter(post => !post.locked && !previous.some(row => row.id === post.id))]);
      setHasMore(data.hasMore);
      setError('');
    } catch { setError('Videos could not be loaded. Check your connection and try again.'); }
    finally { loadingMore.current = false; setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Whichever card fills the screen is the one that plays.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting && entry.intersectionRatio >= 0.7) setActiveId((entry.target as HTMLElement).dataset.id ?? null);
    }, { root, threshold: [0.7] });
    root.querySelectorAll('[data-id]').forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [items.length]);

  const activeIndex = Math.max(0, items.findIndex(post => post.id === activeId));
  useEffect(() => {
    if (hasMore && items.length && activeIndex >= items.length - 3) void load(items[items.length - 1].created_at);
  }, [activeIndex, items, hasMore, load]);

  const like = async (post: Post) => {
    if (!user) { showError('Log in to like videos.'); return; }
    const had = post.likes?.some(row => row.user_id === user.id);
    const apply = (on: boolean) => setItems(previous => previous.map(row => row.id === post.id ? { ...row, likes: [...(row.likes ?? []).filter(l => l.user_id !== user.id), ...(on ? [{ user_id: user.id }] : [])] } : row));
    apply(!had);
    if (!had) tap();
    try {
      const result = await api<{ active: boolean }>(`/api/posts/${post.id}/like`, { method: 'POST', body: had ? { active: false } : {} });
      apply(result.active);
    } catch (cause) { apply(!!had); showError(cause instanceof Error ? cause.message : 'Your like could not be saved.'); }
  };

  return (
    <div className="lune-dark fixed inset-0 z-[70] bg-black text-white">
      <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))} aria-label="Back" className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/40 ring-1 ring-white/15 backdrop-blur-md"><ArrowLeft size={20} /></button>
      <p className="pointer-events-none absolute inset-x-0 top-[max(1.1rem,env(safe-area-inset-top))] z-10 text-center font-display text-base font-semibold drop-shadow">Watch</p>
      <div ref={scroller} className="h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((post, index) => (
          <div key={post.id} data-id={post.id}>
            <WatchCard post={post} near={Math.abs(index - activeIndex) <= 1} active={post.id === (activeId ?? items[0]?.id)} muted={muted} onToggleMute={() => setMuted(value => !value)} onLike={like} />
          </div>
        ))}
        {loading && <div role="status" className="flex h-[100dvh] items-center justify-center gap-2 text-white/70"><Loader2 className="h-5 w-5 animate-spin" />Loading videos…</div>}
        {!loading && !items.length && (
          <div className="flex h-[100dvh] flex-col items-center justify-center gap-3 px-8 text-center">
            <p className="font-display text-xl font-semibold">{error ? 'Couldn’t load videos' : 'No videos yet'}</p>
            <p className="max-w-xs text-sm text-white/60">{error || 'When members post videos, they’ll play here one after another. Be the first: tap + and add a video.'}</p>
            {error && <button type="button" onClick={() => { setLoading(true); void load(); }} className="lune-btn h-10 px-5 text-sm">Try again</button>}
          </div>
        )}
        {!loading && items.length > 0 && !hasMore && (
          <div className="flex h-[40dvh] snap-start items-center justify-center px-8 text-center text-sm text-white/50">You’re all caught up.</div>
        )}
      </div>
    </div>
  );
};

export default Watch;
