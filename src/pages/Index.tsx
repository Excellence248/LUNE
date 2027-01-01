import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '@/components/lune/Layout';
import FeedCard from '@/components/lune/FeedCard';
import CreatePost from '@/components/lune/CreatePost';
import Segmented from '@/components/lune/Segmented';
import TrendingSidebar from '@/components/lune/TrendingSidebar';
import { EmptyState } from '@/components/lune/Brand';
import GettingStarted from '@/components/lune/GettingStarted';
import WelcomeBurst from '@/components/lune/WelcomeBurst';
import PullToRefresh from '@/components/lune/PullToRefresh';
import { useSwipeTabs } from '@/lib/gestures';
import StoriesBar from '@/components/lune/Stories';
import FeaturedCreator from '@/components/lune/FeaturedCreator';
import { ModerationBanner } from '@/components/lune/ModerationNotices';
import { Clapperboard, RefreshCw, Info, AlertTriangle, ArrowUp } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useSocial } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';

const FEED_STEP = 10;
type FeedTab = 'all' | 'following';
const FEEDS: [FeedTab, string][] = [['all', 'For you'], ['following', 'Following']];

const PostSkeleton = () => (
  <div className="p-5 md:px-6 flex gap-3.5 animate-pulse">
    <div className="h-11 w-11 rounded-full glass-soft" />
    <div className="flex-1 space-y-3 pt-1">
      <div className="h-3 w-32 rounded-full glass-soft" />
      <div className="h-3 w-full rounded-full glass-soft" />
      <div className="h-3 w-2/3 rounded-full glass-soft" />
    </div>
  </div>
);

const Index = () => {
  const { posts: allPosts, refreshFeed, loading, feedError, hasMore, loadMore, loadingMore, isFollowing } = useSocial();
  const [tab, setTab] = useState<'all' | 'following'>('all');
  const sentinel = useRef<HTMLDivElement>(null);
  // Swipe sideways across the feed to switch between For you and Following.
  const feedColumn = useRef<HTMLDivElement>(null);
  const { user } = useWallet();
  useSwipeTabs(feedColumn, () => setTab('following'), () => setTab('all'), !!user);
  const tabPosts = tab === 'following' ? allPosts.filter(post => post.user_id === user?.id || isFollowing(post.user_id)) : allPosts;

  // While you are reading further down, new posts wait behind a "new posts" pill instead of pushing the
  // feed down under your thumb. At the top of the page they appear straight away. Your own posts always show.
  const [readingDown, setReadingDown] = useState(false);
  const [shownUpTo, setShownUpTo] = useState<string | null>(null);
  useEffect(() => {
    const onScroll = () => setReadingDown(window.scrollY > 400);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const newest = tabPosts[0]?.created_at ?? null;
  useEffect(() => { if (!readingDown || !shownUpTo) setShownUpTo(newest); }, [readingDown, newest, shownUpTo]);
  const waiting = readingDown && shownUpTo ? tabPosts.filter(post => post.created_at > shownUpTo && post.user_id !== user?.id) : [];
  const posts = waiting.length ? tabPosts.filter(post => !waiting.includes(post)) : tabPosts;
  const showNew = () => { setShownUpTo(newest); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const [refreshing, setRefreshing] = useState(false);
  const refreshBusy = useRef(false);
  const handleRefresh = async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    setRefreshing(true);
    try {
      await refreshFeed();
    } finally {
      refreshBusy.current = false;
      setRefreshing(false);
    }
  };

  // Cards go on screen ten at a time: building all of a page's posts at once froze phones for
  // seconds whenever the feed opened. More cards, then older posts, come as the end comes into view.
  const [shown, setShown] = useState(FEED_STEP);
  useEffect(() => setShown(FEED_STEP), [tab]);
  const moreHere = shown < posts.length;
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !(moreHere || hasMore)) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      if (moreHere) setShown(count => count + FEED_STEP); else void loadMore();
    }, { rootMargin: '600px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore, allPosts.length, moreHere, shown]);

  return (
    <Layout noPadding className="flex justify-center gap-8 xl:px-8">
      <WelcomeBurst />
      <PullToRefresh onRefresh={refreshFeed} />
      {waiting.length > 0 && (
        <button type="button" onClick={showNew}
          className="glass-accent fixed left-1/2 top-[calc(8.25rem+env(safe-area-inset-top))] z-40 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold animate-in fade-in slide-in-from-top-2 lg:left-[calc(50%+9rem)]">
          <ArrowUp size={15} />{waiting.length} new {waiting.length === 1 ? 'post' : 'posts'}
          <span className="flex -space-x-2">
            {waiting.slice(0, 3).map(post => <Avatar key={post.id} className="h-5 w-5 ring-2 ring-lune-500"><AvatarImage src={post.profiles?.avatar_url} /><AvatarFallback className="bg-lune-900 text-[8px]">{(post.profiles?.username ?? '?')[0]?.toUpperCase()}</AvatarFallback></Avatar>)}
          </span>
        </button>
      )}
      <div ref={feedColumn} className="flex-1 w-full max-w-2xl min-w-0 lg:border-x border-white/[0.06] bg-background/40">
        {/* One floating row: which feed, Watch, and refresh. */}
        <div className="edge-top sticky top-[calc(4rem+env(safe-area-inset-top))] z-30 flex h-14 items-center gap-2 px-3 md:px-6 lg:top-[72px]">
          <h1 className={user ? 'sr-only' : 'mr-auto font-display text-xl font-bold'}>Home</h1>
          {user && <Segmented label="Feed" value={tab} onChange={(next: FeedTab) => setTab(next)} options={FEEDS} className="min-w-0 flex-1 sm:mr-auto sm:max-w-xs" />}
          <Link to="/watch" aria-label="Watch videos" className="glass flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-white transition-transform active:scale-95"><Clapperboard size={17} className="text-lune-300" /><span className="max-[400px]:sr-only">Watch</span></Link>
          {/* On a touch screen you pull the page down to refresh. */}
          <button
            aria-label="Refresh feed"
            disabled={refreshing || loading}
            onClick={handleRefresh}
            className="glass hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/80 transition-transform hover:text-white active:scale-95 disabled:opacity-40 lg:flex"
          >
            <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </div>

        <ModerationBanner />
        <StoriesBar />
        {tab === 'all' && <FeaturedCreator />}
        <CreatePost key={user?.id || 'guest'} />

        <GettingStarted />
        <div className="mx-4 md:mx-6 my-3 flex items-start gap-2.5 rounded-2xl border border-white/[0.06] glass-soft px-3.5 py-2.5 text-xs text-white/40 leading-relaxed">
          <Info size={14} className="mt-0.5 shrink-0 text-lune-300/70" />
          <p>Posts are user-submitted and not fact-checked. Nothing here is financial advice.</p>
        </div>

        {feedError && posts.length > 0 && <div className="mx-4 my-3 space-y-2 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 md:mx-6"><p role="alert" className="text-sm text-amber-200">{feedError}</p><button onClick={handleRefresh} disabled={refreshing} className="text-sm font-semibold text-amber-100 disabled:opacity-50">{refreshing ? 'Retrying…' : 'Retry refresh'}</button></div>}
        <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {posts.length ? (
            posts.slice(0, shown).map(post => <FeedCard key={post.id} post={post} />)
          ) : loading ? (
            <div role="status" aria-label="Loading posts">
              <PostSkeleton />
              <PostSkeleton />
              <PostSkeleton />
            </div>
          ) : feedError ? (
            <EmptyState icon={AlertTriangle} title="Feed couldn't load">
              <span role="alert">{feedError}</span>
              <button onClick={handleRefresh} disabled={refreshing} className="lune-btn h-9 mt-4 block mx-auto">{refreshing ? 'Retrying…' : 'Retry'}</button>
            </EmptyState>
          ) : (
            tab === 'following' ? <EmptyState moon title="Nothing from people you follow yet">Follow a few members and their posts will show up here.</EmptyState> :
            <EmptyState moon title="It’s quiet up here">
              No posts yet. Be the first to share something with the community.
              <span className="mt-4 flex justify-center gap-2">
                {user ? <button onClick={() => { const box = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Write a public post"]'); box?.scrollIntoView({ behavior: 'smooth', block: 'center' }); box?.focus(); }} className="lune-btn h-9">Write a post</button> : <Link to="/signup" className="lune-btn inline-flex h-9 items-center">Create account</Link>}
              </span>
            </EmptyState>
          )}
        </div>
        {(moreHere || hasMore) && <div ref={sentinel} className="p-5 flex justify-center">{moreHere
          ? <button onClick={() => setShown(count => count + FEED_STEP)} className="lune-btn h-9">Show more posts</button>
          : <button onClick={loadMore} disabled={loadingMore || refreshing} className="lune-btn h-9">{loadingMore ? 'Loading…' : 'Load older posts'}</button>}</div>}
      </div>
      <TrendingSidebar />
    </Layout>
  );
};

export default Index;
