import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDistanceToNowStrict } from 'date-fns';
import { Heart, MessageCircle } from 'lucide-react';
import { PostListSkeleton } from './Skeletons';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/lune/Brand';
import FeedCard from '@/components/lune/FeedCard';
import { useSocial, type Post, type Reply } from '@/context/SocialContext';
import { api } from '@/lib/api';
import { useMutedWords } from '@/lib/mutedWords';
import { useWallet } from '@/context/WalletContext';

export type ActivityKind = 'posts' | 'replies' | 'media' | 'reposts';

interface ProfileActivityProps {
  user: { id: string; username: string; avatar: string; walletAddress: string | null };
  kind: ActivityKind;
  personal?: boolean;
}

interface ReplyItem { reply: Reply; post: { id: string; content: string; author: string } }

const EMPTY: Record<ActivityKind, { mine: [string, string]; theirs: (name: string) => [string, string] }> = {
  posts: { mine: ['Your story starts here', 'Share your first post from the feed. It will appear here.'], theirs: name => ['No posts yet', `@${name} hasn't posted anything yet.`] },
  replies: { mine: ['No replies yet', 'Join a conversation: your replies to posts will show up here.'], theirs: name => ['No replies yet', `@${name} hasn't replied to anyone yet.`] },
  media: { mine: ['No pictures yet', 'Posts with pictures you share will collect here.'], theirs: name => ['No pictures yet', `@${name} hasn't shared any pictures yet.`] },
  reposts: { mine: ['No reposts yet', 'Repost something worth sharing and find it here.'], theirs: name => ['No reposts yet', `@${name} hasn't reposted anything yet.`] },
};

/** One reply on a profile, with the post it answers. */
const ReplyRow = ({ item }: { item: ReplyItem }) => (
  <Link to={`/post/${item.post.id}`} className="block px-4 py-4 transition-colors hover:bg-white/[0.02] md:px-6">
    <p className="mb-1.5 flex items-center gap-1.5 text-xs text-white/40">
      <MessageCircle size={13} className="text-lune-300" />
      Replying to <span className="text-lune-300">@{item.reply.reply_to_username ?? item.post.author}</span>
      <span>· {formatDistanceToNowStrict(new Date(item.reply.created_at))}</span>
    </p>
    <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-white/85">{item.reply.content}</p>
    {item.post.content && <p className="mt-2 line-clamp-2 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-sm text-white/50">{item.post.content}</p>}
    {!!item.reply.likes?.length && <p className="mt-2 flex items-center gap-1 text-xs text-pink-300/80"><Heart size={12} className="fill-current" />{item.reply.likes.length}</p>}
  </Link>
);

const ProfileActivity = ({ user, kind, personal = true }: ProfileActivityProps) => {
  const { posts: feedPosts } = useSocial();
  const { user: viewer } = useWallet();
  const muted = useMutedWords(viewer?.id);
  const [posts, setPosts] = useState<Post[]>([]);
  const [replies, setReplies] = useState<ReplyItem[]>([]);
  const [limit, setLimit] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const fetchActivity = async () => {
      setLoading(true);
      setError('');
      try {
        const path = `/api/profiles/${encodeURIComponent(user.username)}/activity?kind=${kind}&limit=${limit}`;
        if (kind === 'replies') {
          const data = await api<{ items: ReplyItem[]; hasMore: boolean }>(path);
          if (!active) return;
          setReplies(data.items);
          setHasMore(data.hasMore);
        } else {
          const data = await api<{ items: Post[]; hasMore: boolean }>(path);
          if (!active) return;
          setPosts(data.items);
          setHasMore(data.hasMore);
        }
      } catch {
        if (active) setError('Profile activity could not be loaded. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void fetchActivity();
    return () => { active = false; };
  }, [user.username, kind, limit, retry, feedPosts]);

  // Posts and replies with a word you muted stay hidden here too (your own never are).
  const shownReplies = replies.filter(item => !muted.hides(item.reply));
  const shownPosts = posts.filter(post => !muted.hides(post));
  const count = kind === 'replies' ? shownReplies.length : shownPosts.length;
  const [title, text] = personal ? EMPTY[kind].mine : EMPTY[kind].theirs(user.username);

  return (
    <div>
      <div className="divide-y divide-white/[0.06]">
        {kind === 'replies'
          ? shownReplies.map(item => <ReplyRow key={item.reply.id} item={item} />)
          : shownPosts.map(post => (
            <FeedCard key={post.id} post={{
              ...post,
              profiles: personal && post.user_id === user.id ? { username: user.username, avatar_url: user.avatar, wallet_address: user.walletAddress } : post.profiles,
              repostedBy: kind === 'reposts' ? user.username : undefined,
            }} />
          ))}
      </div>
      {loading && count === 0 && <PostListSkeleton count={2} label="Loading activity" />}
      {error && <div className="space-y-3 p-6 text-center"><p role="alert" className="text-sm text-red-200">{error}</p><Button variant="outline" onClick={() => setRetry(previous => previous + 1)}>Try again</Button></div>}
      {!loading && !error && count === 0 && <EmptyState title={title}>{text}</EmptyState>}
      {!error && hasMore && <div className="p-5 text-center"><Button variant="outline" disabled={loading} className="rounded-full border-white/10" onClick={() => setLimit(previous => previous + 30)}>{loading ? 'Loading…' : 'Load more'}</Button></div>}
    </div>
  );
};

export default ProfileActivity;
