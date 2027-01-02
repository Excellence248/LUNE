"use client";
import VerifiedBadge from '@/components/lune/VerifiedBadge';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Repeat2, Heart, Coins, SendHorizontal, MoreHorizontal, Trash2, Flag, Ban, Users, ListTree, Bookmark, Quote, Pencil, Pin, Image as ImageIcon, X, BarChart2, Send, Share2, Crown, Languages, ThumbsDown } from 'lucide-react';
import ReactionButton, { type PostReaction } from './Reactions';
import ShareToChat, { postLink, sharePost } from './ShareToChat';
import { compactCount, watchView } from '@/lib/views';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import CreatePost from './CreatePost';
import { PollView, QuoteCard } from './PostExtras';
import MentionSuggestions from './MentionSuggestions';
import ImageGrid, { Lightbox } from './ImageGrid';
import LinkPreview, { URL_PATTERN, firstLink, shortLink } from './LinkPreview';
import LockedPost from './LockedPost';
import { PICTURE_TYPES, sized } from '@/lib/images';
import Translate from './Translate';
import { useFeatures } from '@/lib/features';
import { hasWords } from '@/lib/translate';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import ConfirmDialog, { type Confirm } from './ConfirmDialog';
import ReportDialog from './ReportDialog';
import { cn } from '@/lib/utils';
import TipModal from './TipModal';
import { useSocial, type Post, type Reply, type ReportTarget } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { useMutedWords } from '@/lib/mutedWords';
import { formatDistanceToNowStrict } from 'date-fns';
import { Link, useNavigate } from 'react-router-dom';
import { showError, showSuccess } from '@/utils/toast';
import { shortWalletAddress } from '@/lib/solana-wallet';
import { displayNameOf } from '@/lib/names';
import { api } from '@/lib/api';

interface FeedCardProps {
  post: Post & { repostedBy?: string };
  initialCommentsOpen?: boolean;
  /** In the For you feed: take this post out and show fewer like it. */
  onLess?: () => void;
}

// Links come first so a #fragment or @ inside an address stays part of the link.
const TAGS = /\$[A-Za-z][A-Za-z0-9]{1,9}\b|(?<![A-Za-z0-9_])@[A-Za-z0-9_]{3,64}|(?<![A-Za-z0-9_&])#[A-Za-z][A-Za-z0-9_]{1,49}/;
const TOKENS = new RegExp(`(${URL_PATTERN.source}|${TAGS.source})`, 'g');

/** Links, $TICKER cashtags, @mentions and #hashtags in post text. */
const renderContent = (text: string, go: (path: string) => void) =>
  text.split(TOKENS).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={e => e.stopPropagation()}
        className="text-lune-300 hover:text-lune-200 hover:underline underline-offset-2 break-all">{shortLink(part)}</a>
    ) : /^(\$[A-Za-z][A-Za-z0-9]{1,9}|@[A-Za-z0-9_]{3,64}|#[A-Za-z][A-Za-z0-9_]{1,49})$/.test(part) ? (
      <button
        key={i}
        onClick={e => {
          e.stopPropagation();
          if (part[0] === '$') go(`/token/${encodeURIComponent(part.slice(1).toUpperCase())}`);
          else if (part[0] === '@') go(`/profile/${encodeURIComponent(part.slice(1))}`);
          else go(`/search?q=${encodeURIComponent(part)}`);
        }}
        className="font-semibold text-lune-300 hover:text-lune-200 hover:underline underline-offset-2"
      >
        {part}
      </button>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );

const shortAgo = (date: string) =>
  formatDistanceToNowStrict(new Date(date))
    .replace(/ seconds?/, 's')
    .replace(/ minutes?/, 'm')
    .replace(/ hours?/, 'h')
    .replace(/ days?/, 'd')
    .replace(/ months?/, 'mo')
    .replace(/ years?/, 'y');

interface ActionButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  icon: React.ElementType;
  count?: number;
  active?: boolean;
  tone: 'lune' | 'up' | 'pink' | 'amber';
  label: string;
  onClick?: () => void;
  fill?: boolean;
}

const ActionButton = React.forwardRef<HTMLButtonElement, ActionButtonProps>(({
  icon: Icon,
  count,
  active,
  tone,
  label,
  disabled,
  onClick,
  fill,
  ...rest
}, ref) => {
  const tones = {
    lune: ['text-lune-300', 'group-hover/btn:text-lune-300', 'group-hover/btn:bg-lune-400/10', 'bg-lune-400/10'],
    up: ['text-emerald-400', 'group-hover/btn:text-emerald-400', 'group-hover/btn:bg-emerald-400/10', 'bg-emerald-400/10'],
    pink: ['text-pink-400', 'group-hover/btn:text-pink-400', 'group-hover/btn:bg-pink-400/10', 'bg-pink-400/10'],
    amber: ['text-amber-300', 'group-hover/btn:text-amber-300', 'group-hover/btn:bg-amber-300/10', 'bg-amber-300/10'],
  }[tone];
  return (
    <button
      ref={ref}
      {...rest}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'group/btn flex items-center gap-1 text-white/40 transition-colors disabled:opacity-40 disabled:pointer-events-none',
        active ? tones[0] : tones[1]
      )}
    >
      {/* 40px on phones (easier to tap), 32px with a mouse. */}
      <span className={cn('h-10 w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors', active ? tones[3] : tones[2])}>
        <Icon size={17} strokeWidth={1.9} className={cn(fill && active && 'fill-current lune-pop')} />
      </span>
      {count !== undefined && <span className="text-xs font-medium tabular-nums min-w-[1ch]">{count > 0 ? count : ''}</span>}
    </button>
  );
});
ActionButton.displayName = 'ActionButton';

const FeedCard = ({ post: sourcePost, initialCommentsOpen = false, onLess }: FeedCardProps) => {
  const navigate = useNavigate();
  const { user: currentUser } = useWallet();
  const muted = useMutedWords(currentUser?.id);
  const { reactToPost, toggleRepost, addComment, followUser, unfollowUser, isFollowing, followingLoading, followingError, deletePost, deleteReply, isBlocked, blockUser, isBookmarked, toggleBookmark } = useSocial();
  const [quoting, setQuoting] = useState(false);
  const features = useFeatures();
  const [translateAsked, setTranslateAsked] = useState(0);
  // Lists send only the newest reply; the full list loads the first time the replies are opened.
  const [fullReplies, setFullReplies] = useState<Reply[] | null>(null);
  // Editing your own post's text, and whether it is pinned to your profile (changed here).
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [edited, setEdited] = useState<{ content: string; at: string } | null>(null);
  const [pinnedHere, setPinnedHere] = useState<boolean | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [isTipOpen, setIsTipOpen] = useState(false);
  const [showComments, setShowComments] = useState(initialCommentsOpen);
  const [commentInput, setCommentInput] = useState('');
  // One picture (or GIF) attached to the reply being written, and a reply picture opened full screen.
  const [replyPicture, setReplyPicture] = useState<File | null>(null);
  const replyPicturePreview = useMemo(() => (replyPicture ? URL.createObjectURL(replyPicture) : null), [replyPicture]);
  useEffect(() => () => { if (replyPicturePreview) URL.revokeObjectURL(replyPicturePreview); }, [replyPicturePreview]);
  const replyPictureInput = useRef<HTMLInputElement>(null);
  const [openPicture, setOpenPicture] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [likeOverride, setLikeOverride] = useState<{ userId: string; kind: PostReaction | null } | null>(null);
  const [sharing, setSharing] = useState(false);
  const card = useRef<HTMLElement>(null);
  const [repostOverride, setRepostOverride] = useState<{ userId: string; active: boolean } | null>(null);
  const [savedReplies, setSavedReplies] = useState<Reply[]>([]);
  // Which reply the box is answering (null: the post itself), and likes on replies changed here.
  const [replyTarget, setReplyTarget] = useState<Reply | null>(null);
  const [replyLikes, setReplyLikes] = useState<Record<string, { active: boolean; count: number }>>({});
  const [replySort, setReplySort] = useState<'top' | 'newest'>('top');
  const [shownThreads, setShownThreads] = useState(5);
  const [caret, setCaret] = useState(0);
  const replyBox = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  useEffect(() => { setLikeOverride(null); }, [sourcePost.likes, currentUser?.id]);
  useEffect(() => { setRepostOverride(null); }, [sourcePost.reposts, currentUser?.id]);
  useEffect(() => { setCommentInput(''); setReplyPicture(null); setSavedReplies([]); }, [sourcePost.id, currentUser?.id]);

  const post = {
    ...sourcePost,
    likes: likeOverride ? [...(sourcePost.likes || []).filter(row => row.user_id !== likeOverride.userId), ...(likeOverride.kind ? [{ user_id: likeOverride.userId, kind: likeOverride.kind }] : [])] : sourcePost.likes,
    reposts: repostOverride ? [...(sourcePost.reposts || []).filter(row => row.user_id !== repostOverride.userId), ...(repostOverride.active ? [{ user_id: repostOverride.userId }] : [])] : sourcePost.reposts,
    replies: [...(fullReplies ?? sourcePost.replies ?? []), ...savedReplies.filter(reply => !(fullReplies ?? sourcePost.replies)?.some(row => row.id === reply.id))]
      .filter(reply => !isBlocked(reply.user_id) && !muted.hides(reply)),
  };
  const hasMedia = !post.locked && !!(post.images?.length || post.image_url || post.video_url);
  const myLike = currentUser ? post.likes?.find(l => l.user_id === currentUser.id) : undefined;
  const myReaction: PostReaction | null = myLike ? myLike.kind ?? 'like' : null;
  const isReposted = currentUser ? post.reposts?.some(r => r.user_id === currentUser.id) : false;
  const following = isFollowing(post.user_id);
  const isOwnPost = currentUser?.id === post.user_id;
  const partial = (sourcePost.reply_count ?? 0) > (sourcePost.replies?.length ?? 0);
  const replyCount = fullReplies ? post.replies.length : Math.max((sourcePost.reply_count ?? sourcePost.replies?.length ?? 0) + savedReplies.filter(reply => !sourcePost.replies?.some(row => row.id === reply.id)).length, post.replies.length);

  useEffect(() => {
    if (!showComments || !partial || fullReplies) return;
    let active = true;
    api<Post>(`/api/posts/${sourcePost.id}`).then(full => { if (active) setFullReplies(full.replies ?? []); }).catch(() => undefined);
    return () => { active = false; };
  }, [showComments, partial, fullReplies, sourcePost.id]);
  // A newer reply count from the feed means there are replies we have not loaded yet.
  useEffect(() => { setFullReplies(previous => (previous && (sourcePost.reply_count ?? 0) > previous.length ? null : previous)); }, [sourcePost.reply_count]);
  const canEdit = isOwnPost && post.post_type !== 'repost' && Date.now() - new Date(post.created_at).getTime() < 15 * 60 * 1000;
  const pinned = pinnedHere ?? !!post.pinned;

  const saveEdit = async () => {
    const text = draftText.trim();
    if (!text) return;
    await handleAction(async () => {
      const saved = await api<Post>(`/api/posts/${post.id}`, { method: 'PATCH', body: { content: text } });
      setEdited({ content: saved.content, at: saved.edited_at ?? new Date().toISOString() });
      setEditing(false);
      showSuccess('Post updated');
    });
  };

  const togglePin = async () => {
    await handleAction(async () => {
      const result = await api<{ pinned: boolean }>(`/api/posts/${post.id}/pin`, { method: 'POST', body: {} });
      setPinnedHere(result.pinned);
      showSuccess(result.pinned ? 'Pinned to your profile' : 'Unpinned from your profile');
    });
  };

  const handleAction = async (action: () => Promise<unknown>) => {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    try {
      await action();
      return true;
    } catch (error) {
      showError(error instanceof Error ? error.message : 'The action could not be saved. Check your login session and try again.');
      return false;
    } finally { busy.current = false; setPending(false); }
  };

  const handleReaction = async (kind: 'repost') => {
    if (!currentUser) return;
    const author = currentUser.id;
    let active = false;
    const succeeded = await handleAction(async () => { active = await toggleRepost(post.id); });
    if (succeeded && kind === 'repost') setRepostOverride({ userId: author, active });
  };

  // Shows at once; put back if the server refuses.
  const react = async (kind: PostReaction | null) => {
    if (!currentUser) return;
    const author = currentUser.id;
    const before = myReaction;
    setLikeOverride({ userId: author, kind });
    let saved: PostReaction | null = kind;
    if (await handleAction(async () => { saved = await reactToPost(post.id, kind); })) setLikeOverride({ userId: author, kind: saved });
    else setLikeOverride({ userId: author, kind: before });
  };

  // Counts a view once the post has been on screen for a moment (never shown for reposts' wrappers twice).
  useEffect(() => (card.current && currentUser ? watchView(card.current, sourcePost.id) : undefined), [sourcePost.id, currentUser]);

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!commentInput.trim() && !replyPicture) || !currentUser) return;
    let reply: Reply | undefined;
    if (await handleAction(async () => { reply = await addComment(post.id, commentInput, replyTarget?.id, replyPicture); })) {
      const savedReply = reply;
      if (savedReply) setSavedReplies(previous => [...previous, savedReply]);
      setCommentInput('');
      setReplyPicture(null);
      setReplyTarget(null);
    }
  };

  const answer = (reply: Reply) => {
    setReplyTarget(reply);
    setShowComments(true);
    requestAnimationFrame(() => replyBox.current?.focus());
  };

  const likeReply = async (reply: Reply) => {
    if (!currentUser) return;
    try {
      const result = await api<{ active: boolean; count: number }>(`/api/replies/${reply.id}/like`, { method: 'POST', body: {} });
      setReplyLikes(previous => ({ ...previous, [reply.id]: result }));
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Your like could not be saved. Please try again.');
    }
  };

  // Replies in conversation order: each reply to the post, then everything that answers it (at any depth).
  const threaded = (() => {
    const list = post.replies ?? [];
    const byId = new Map(list.map(reply => [reply.id, reply]));
    const rootOf = (reply: Reply) => {
      let current = reply;
      for (let hops = 0; current.parent_id && byId.has(current.parent_id) && hops < 50; hops++) current = byId.get(current.parent_id) as Reply;
      return current.id;
    };
    const likesOf = (reply: Reply) => replyLikes[reply.id]?.count ?? reply.likes?.length ?? 0;
    const tops = list.filter(reply => !reply.parent_id || !byId.has(reply.parent_id));
    // Top: most liked first (then oldest); Newest: most recent first. Answers stay under their reply, in order.
    const ordered = [...tops].sort((a, b) => replySort === 'top'
      ? likesOf(b) - likesOf(a) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      : new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return ordered.map(top => [{ reply: top, nested: false }, ...list.filter(reply => reply.id !== top.id && rootOf(reply) === top.id).map(reply => ({ reply, nested: true }))]);
  })();

  const navigateToProfile = (username?: string) => {
    if (username) navigate(`/profile/${encodeURIComponent(username)}`);
  };

  const goTo = (path: string) => navigate(path);

  const isRepost = post.post_type === 'repost';
  const displayUsername = isRepost ? post.repost_username : post.profiles?.username;
  // The name shown as them (their chosen display name, else username); the @handle is always the username.
  const displayName = displayNameOf({ username: displayUsername, display_name: isRepost ? '' : post.profiles?.display_name, wallet_address: post.profiles?.wallet_address });
  const handle = displayUsername && displayUsername === post.profiles?.wallet_address ? shortWalletAddress(displayUsername) : displayUsername;
  const body = isRepost && post.repost_content ? post.repost_content : post.content;

  const askDeletePost = () => setConfirm({
    title: 'Delete this post?',
    description: 'It disappears for everyone, along with its likes, reposts and replies. This can’t be undone.',
    action: 'Delete',
    run: async () => { await deletePost(post.id); setDeleted(true); showSuccess('Post deleted'); },
  });
  const askBlock = () => setConfirm({
    title: `Block @${displayUsername}?`,
    description: 'You won’t see their posts, and neither of you can follow, reply to, like or repost the other. You can unblock them from their profile.',
    action: 'Block',
    run: async () => { await blockUser(post.user_id); showSuccess(`@${displayUsername} is blocked`); },
  });
  const askDeleteReply = (reply: Reply) => setConfirm({
    title: 'Delete this reply?',
    description: 'It disappears for everyone. This can’t be undone.',
    action: 'Delete',
    run: async () => {
      await deleteReply(post.id, reply.id);
      setSavedReplies(previous => previous.filter(row => row.id !== reply.id));
      showSuccess('Reply deleted');
    },
  });

  if (deleted) return null;

  return (
    <article ref={card} className="lune-spot lune-spot--soft px-4 md:px-6 py-4 hover:bg-white/[0.02] hover:shadow-[inset_3px_0_0_0_hsl(271_91%_65%/0.55)] transition-[background-color,box-shadow] [content-visibility:auto] [contain-intrinsic-size:auto_420px]">
      {openPicture && <Lightbox images={[openPicture]} start={0} onClose={() => setOpenPicture(null)} />}
      {pinned && post.pinned !== undefined && (
        <p className="mb-2 ml-7 flex items-center gap-2 text-xs font-medium text-white/40"><Pin size={13} className="text-lune-300" />Pinned</p>
      )}
      {(post.repostedBy || (isRepost && post.profiles?.username)) && (
        <button
          onClick={() => navigateToProfile(post.repostedBy || post.profiles?.username)}
          className="flex items-center gap-2 mb-2 ml-7 text-xs font-medium text-white/40 hover:text-lune-300 transition-colors"
        >
          <Repeat2 size={14} />
          <span>{post.repostedBy || post.profiles?.username} reposted</span>
        </button>
      )}

      <div className="flex gap-3.5">
        <button onClick={() => navigateToProfile(displayUsername)} className="shrink-0 h-fit" aria-label={`View ${displayUsername || 'user'}'s profile`}>
          <Avatar className="w-12 h-12 ring-2 ring-lune-400/15 hover:ring-lune-400/60 transition-all">
            <AvatarImage src={isRepost ? undefined : post.profiles?.avatar_url} />
            <AvatarFallback className="bg-gradient-to-br from-lune-600/70 to-lune-900 text-lune-100 text-sm font-semibold">
              {displayName[0]?.toUpperCase() || 'U'}
            </AvatarFallback>
          </Avatar>
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 text-[15px]">
            <button
              onClick={() => navigateToProfile(displayUsername)}
              className="font-semibold text-white hover:underline truncate"
              title={post.profiles?.wallet_address || undefined}
            >
              {displayName}
            </button>
            <VerifiedBadge username={displayUsername} />
            {handle && <span className="text-white/35 truncate hidden sm:inline">@{handle}</span>}
            <span className="text-white/25">·</span>
            <Link to={`/post/${post.id}`} aria-label="Open post and replies" className="shrink-0 text-sm text-white/35 hover:underline">
              <time dateTime={post.created_at} title={new Date(post.created_at).toLocaleString()}>{shortAgo(post.created_at)}</time>
              {(edited || post.edited_at) && <span className="ml-1 text-white/30" title={`Edited ${new Date(edited?.at ?? post.edited_at as string).toLocaleString()}`}>· edited</span>}
            </Link>
            <div className="ml-auto flex shrink-0 items-center gap-1">
            {!isOwnPost && currentUser && !isRepost && (
              <button
                disabled={pending || followingLoading || !!followingError}
                title={followingError || undefined}
                onClick={() => handleAction(() => following ? unfollowUser(post.user_id) : followUser(post.user_id))}
                className={cn(
                  'shrink-0 text-xs font-semibold h-7 px-3 rounded-full border transition-all disabled:opacity-50',
                  following
                    ? 'border-white/10 text-white/50 hover:text-red-300 hover:border-red-400/30'
                    : 'border-lune-400/40 text-lune-200 bg-lune-500/10 hover:bg-lune-500/20'
                )}
              >
                {following ? 'Following' : 'Follow'}
              </button>
            )}
            {currentUser && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button aria-label="More options for this post" className="flex h-7 w-7 items-center justify-center rounded-full text-white/40 transition-colors hover:bg-white/10 hover:text-white">
                    <MoreHorizontal size={16} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setSharing(true)}><Send className="mr-2 h-4 w-4" />Send in a chat</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void sharePost(isRepost && post.original_post_id ? post.original_post_id : post.id, post.content)}><Share2 className="mr-2 h-4 w-4" />{typeof navigator !== 'undefined' && 'share' in navigator ? 'Share…' : 'Copy link'}</DropdownMenuItem>
                  {features.translate && currentUser && !post.locked && hasWords(edited?.content ?? body) && <DropdownMenuItem onSelect={() => setTranslateAsked(count => count + 1)}><Languages className="mr-2 h-4 w-4" />Translate</DropdownMenuItem>}
                  {isOwnPost ? (
                    <>
                      {canEdit && <DropdownMenuItem onSelect={() => { setDraftText(edited?.content ?? post.content); setEditing(true); }}><Pencil className="mr-2 h-4 w-4" />Edit post</DropdownMenuItem>}
                      {!isRepost && !post.thread_root_id && <DropdownMenuItem onSelect={() => void togglePin()}><Pin className="mr-2 h-4 w-4" />{pinned ? 'Unpin from profile' : 'Pin to your profile'}</DropdownMenuItem>}
                      <DropdownMenuItem className="text-red-300 focus:text-red-200" onSelect={askDeletePost}><Trash2 className="mr-2 h-4 w-4" />Delete post</DropdownMenuItem>
                    </>
                  ) : (
                    <>
                      {onLess && <DropdownMenuItem onSelect={onLess}><ThumbsDown className="mr-2 h-4 w-4" />Show less like this</DropdownMenuItem>}
                      <DropdownMenuItem onSelect={() => setReporting({ type: 'post', id: post.id, label: `Post by @${displayUsername}` })}><Flag className="mr-2 h-4 w-4" />Report post</DropdownMenuItem>
                      <DropdownMenuItem className="text-red-300 focus:text-red-200" onSelect={askBlock}><Ban className="mr-2 h-4 w-4" />Block @{displayUsername}</DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            </div>
          </div>

          {post.locked ? <LockedPost username={displayUsername} name={displayUsername ? `@${displayUsername}` : 'this member'} /> : (
            editing ? null : (
              <Translate kind="post" id={isRepost && post.original_post_id ? post.original_post_id : post.id} text={edited?.content ?? body} version={edited?.at ?? post.edited_at ?? ''} asked={translateAsked}>
                {text => <p className="selectable mt-1.5 text-[16px] text-white/90 leading-[1.6] whitespace-pre-wrap break-words">{renderContent(text, goTo)}</p>}
              </Translate>
            )
          )}
          {editing && (
            <div className="mt-2 space-y-2">
              <textarea value={draftText} maxLength={2000} rows={3} autoFocus aria-label="Edit your post" onChange={event => setDraftText(event.target.value)}
                className="lune-input w-full resize-none px-3.5 py-2.5 text-[16px] leading-relaxed" />
              <div className="flex items-center justify-end gap-2">
                <span className="mr-auto text-xs text-white/35">You can edit for 15 minutes after posting.</span>
                <button type="button" onClick={() => setEditing(false)} disabled={pending} className="rounded-full px-3 py-1.5 text-sm text-white/60 hover:text-white">Cancel</button>
                <button type="button" onClick={() => void saveEdit()} disabled={pending || !draftText.trim()} className="lune-btn h-9 px-4 text-sm">{pending ? 'Saving…' : 'Save'}</button>
              </div>
            </div>
          )}

          <ImageGrid images={post.images?.length ? post.images : post.image_url ? [post.image_url] : []} />
          {post.video_url && (
            <video src={post.video_url} controls playsInline preload="metadata" onClick={e => e.stopPropagation()}
              className="mt-3 max-h-[480px] w-full rounded-3xl border border-white/10 bg-black shadow-[0_18px_40px_-22px_rgba(0,0,0,0.85)]" aria-label="Video" />
          )}
          {!editing && !post.images?.length && !post.image_url && !post.video_url && !post.quote && !post.poll && (() => {
            const link = firstLink(edited?.content ?? body);
            return link ? <LinkPreview url={link} /> : null;
          })()}
          {post.quote && <QuoteCard quote={post.quote} />}
          {post.poll && <PollView postId={post.id} poll={post.poll} />}

          {(post.community || (!!post.thread_count && !initialCommentsOpen)) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              {post.community && <Link to={`/communities/${post.community.slug}`} className="inline-flex items-center gap-1 rounded-full border border-lune-400/25 bg-lune-500/10 px-2.5 py-1 font-medium text-lune-200 hover:bg-lune-500/20"><Users size={12} />{post.community.name}</Link>}
              {!!post.thread_count && !initialCommentsOpen && <Link to={`/post/${post.id}`} className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 font-medium text-white/60 hover:border-lune-400/40 hover:text-white"><ListTree size={12} />Show thread · {post.thread_count + 1} posts</Link>}
            </div>
          )}

          {/* Reply, repost or quote, like and views on the left; save and tip apart on the right, so a tap on like can't land on them. */}
          {!post.locked && (
          <div className={cn('flex items-center max-w-md', hasMedia ? 'mt-3 rounded-full bg-white/[0.05] px-1.5 ring-1 ring-white/10 sm:px-2' : 'mt-2.5 -ml-2')}>
            <div className="flex min-w-0 items-center gap-1 min-[420px]:gap-2.5 sm:gap-3">
            <ActionButton
              icon={MessageCircle}
              tone="lune"
              label="Replies"
              data-key="reply"
              count={replyCount}
              active={showComments}
              onClick={() => setShowComments(!showComments)}
            />
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <ActionButton
                  icon={Repeat2}
                  tone="up"
                  label={!currentUser ? 'Log in to repost' : isReposted ? 'Reposted. Open repost options' : 'Repost or quote'}
                  count={(post.reposts?.length || 0) + (post.quote_count || 0)}
                  active={isReposted}
                  disabled={!currentUser || pending}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => void handleReaction('repost')}><Repeat2 className="mr-2 h-4 w-4" />{isReposted ? 'Undo repost' : 'Repost'}{!!post.reposts?.length && <span className="ml-auto pl-4 text-xs text-white/40">{post.reposts.length}</span>}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setQuoting(true)}><Quote className="mr-2 h-4 w-4" />Quote post{!!post.quote_count && <span className="ml-auto pl-4 text-xs text-white/40">{post.quote_count}</span>}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ReactionButton likes={post.likes || []} mine={myReaction} signedIn={!!currentUser} disabled={!currentUser || pending} onReact={kind => void react(kind)} />
            {post.views !== undefined && (
              <span title={`${post.views.toLocaleString()} views`} aria-label={`${post.views.toLocaleString()} views`} className="flex items-center gap-1 text-white/40">
                <span className="flex h-10 w-7 sm:h-8 sm:w-8 items-center justify-center"><BarChart2 size={16} strokeWidth={1.9} /></span>
                <span className="text-xs font-medium tabular-nums">{post.views > 0 ? compactCount(post.views) : ''}</span>
              </span>
            )}
            </div>
            <div className="ml-auto flex items-center pl-1 sm:gap-2 sm:pl-3">
            {currentUser && (
              <ActionButton
                icon={Bookmark}
                tone="lune"
                fill
                label={isBookmarked(post.id) ? 'Remove from saved' : 'Save post'}
                active={isBookmarked(post.id)}
                onClick={() => void toggleBookmark(post.id).then(active => showSuccess(active ? 'Saved to your bookmarks' : 'Removed from your bookmarks')).catch(error => showError(error instanceof Error ? error.message : 'That could not be saved.'))}
              />
            )}
            {!isOwnPost && <ActionButton icon={Coins} tone="amber" label={currentUser ? `Tip @${displayUsername || 'author'} in USDC` : 'Log in to tip'} disabled={!currentUser} onClick={() => setIsTipOpen(true)} />}
            </div>
          </div>
          )}

          {!showComments && !!post.replies?.length && (() => {
            const count = replyCount;
            const latest = post.replies[post.replies.length - 1];
            return (
              <button type="button" onClick={() => setShowComments(true)} className="mt-2 block w-full rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-left transition-colors hover:bg-white/[0.05]">
                <span className="text-xs font-semibold text-lune-300">{isOwnPost ? `${count} ${count === 1 ? 'reply' : 'replies'} on your post` : `View ${count === 1 ? '1 reply' : `all ${count} replies`}`}</span>
                <span className="mt-0.5 block truncate text-xs text-white/55"><span className="font-semibold text-white/75">{displayNameOf(latest.profiles)}</span> {latest.content}</span>
              </button>
            );
          })()}

          {showComments && (
            <div className="mt-3 rounded-2xl border border-white/[0.06] glass-soft p-3 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white/70">{replyCount ? `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}` : 'Replies'}{partial && !fullReplies && <span className="ml-2 font-normal text-white/40">Loading…</span>}</span>
                <span className="flex items-center gap-3">
                  {threaded.length > 1 && (
                    <span className="flex rounded-full border border-white/10 p-0.5" role="radiogroup" aria-label="Sort replies">
                      {(['top', 'newest'] as const).map(option => (
                        <button key={option} type="button" role="radio" aria-checked={replySort === option} onClick={() => setReplySort(option)}
                          className={cn('rounded-full px-2.5 py-0.5 capitalize transition-colors', replySort === option ? 'bg-lune-500/30 text-white' : 'text-white/45 hover:text-white')}>{option}</button>
                      ))}
                    </span>
                  )}
                  {!initialCommentsOpen && <Link to={`/post/${post.id}`} className="text-lune-300 hover:underline">Open post</Link>}
                </span>
              </div>
              <div className="space-y-3">
              {threaded.length ? (
                (initialCommentsOpen ? threaded : threaded.slice(0, shownThreads)).flat().map(({ reply, nested }) => {
                  const liked = replyLikes[reply.id]?.active ?? !!(currentUser && reply.likes?.some(like => like.user_id === currentUser.id));
                  const likeCount = replyLikes[reply.id]?.count ?? reply.likes?.length ?? 0;
                  return (
                  <div key={reply.id} className={cn('flex gap-2.5', nested && 'ml-4 border-l border-white/10 pl-3')}>
                    <button onClick={() => navigateToProfile(reply.profiles?.username)} className="shrink-0 h-fit">
                      <Avatar className="w-7 h-7 ring-1 ring-white/10">
                        <AvatarImage src={reply.profiles?.avatar_url} />
                        <AvatarFallback className="bg-lune-900 text-[10px] text-lune-200 font-semibold">
                          {displayNameOf(reply.profiles)[0]?.toUpperCase() || 'U'}
                        </AvatarFallback>
                      </Avatar>
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-xs">
                        <button
                          onClick={() => navigateToProfile(reply.profiles?.username)}
                          className="font-semibold text-white hover:underline"
                        >
                          {displayNameOf(reply.profiles)}
                        </button>
                        <VerifiedBadge username={reply.profiles?.username} />
                        {reply.supporter && <span title="Subscriber" aria-label="Subscriber" className="inline-flex text-amber-300"><Crown size={12} className="fill-current" /></span>}
                        {reply.user_id === post.user_id && <span className="rounded-full border border-lune-400/30 bg-lune-500/15 px-1.5 py-px text-[10px] font-semibold text-lune-200">Author</span>}
                        {reply.profiles?.username && <span className="truncate text-white/30">@{reply.profiles.username}</span>}
                        <span className="text-white/30">· {shortAgo(reply.created_at)}</span>
                        {currentUser && (
                          reply.user_id === currentUser.id ? (
                            <button onClick={() => askDeleteReply(reply)} aria-label="Delete your reply" title="Delete reply" className="ml-auto text-white/30 hover:text-red-300"><Trash2 size={13} /></button>
                          ) : (
                            <button onClick={() => setReporting({ type: 'reply', id: reply.id, label: `Reply by @${reply.profiles?.username}` })} aria-label="Report this reply" title="Report reply" className="ml-auto text-white/30 hover:text-amber-300"><Flag size={13} /></button>
                          )
                        )}
                      </div>
                      {nested && reply.reply_to_username && <p className="text-[11px] text-white/35">Replying to <button onClick={() => navigateToProfile(reply.reply_to_username ?? undefined)} className="text-lune-300 hover:underline">@{reply.reply_to_username}</button></p>}
                      {reply.content && <Translate kind="reply" id={reply.id} text={reply.content} className="mt-0.5">{text => <p className="selectable whitespace-pre-wrap text-sm text-white/70 leading-relaxed break-words">{renderContent(text, goTo)}</p>}</Translate>}
                      {reply.image_url && (
                        <button type="button" onClick={() => setOpenPicture(reply.image_url ?? null)} aria-label="Open picture" className="mt-1.5 block overflow-hidden rounded-xl border border-white/10">
                          <img src={sized(reply.image_url, 640)} alt="Picture in reply" loading="lazy" className="max-h-64 max-w-full object-cover" />
                        </button>
                      )}
                      <div className="mt-1 flex items-center gap-4 text-[11px] text-white/40">
                        <button type="button" disabled={!currentUser} onClick={() => answer(reply)} aria-label={`Reply to @${reply.profiles?.username ?? 'this reply'}`} className="flex items-center gap-1 hover:text-lune-300 disabled:opacity-50"><MessageCircle size={13} />Reply</button>
                        <button type="button" disabled={!currentUser} onClick={() => void likeReply(reply)} aria-pressed={liked} aria-label={liked ? 'Unlike reply' : 'Like reply'} className={cn('flex items-center gap-1 transition-colors disabled:opacity-50', liked ? 'text-pink-400' : 'hover:text-pink-400')}>
                          <Heart size={13} className={cn(liked && 'fill-current')} />{likeCount > 0 && <span className="tabular-nums">{likeCount}</span>}
                        </button>
                      </div>
                    </div>
                  </div>
                  );
                })
              ) : (
                <p className="text-xs text-white/35 px-1">No replies yet. Start the conversation.</p>
              )}
              {!initialCommentsOpen && threaded.length > shownThreads && (
                <button type="button" onClick={() => setShownThreads(count => count + 5)} className="w-full rounded-xl border border-white/[0.06] py-2 text-xs font-semibold text-lune-300 transition-colors hover:bg-white/[0.04]">
                  Show more replies ({threaded.slice(shownThreads).flat().length})
                </button>
              )}
              </div>

              {currentUser ? (
                <form onSubmit={handleComment} className="space-y-1.5 pt-1">
                  {replyTarget && (
                    <p className="flex items-center gap-2 px-1 text-xs text-white/50">
                      Replying to <span className="font-semibold text-lune-300">@{replyTarget.profiles?.username}</span>
                      <button type="button" onClick={() => setReplyTarget(null)} aria-label="Cancel replying to this reply" className="ml-auto text-white/40 hover:text-white">✕</button>
                    </p>
                  )}
                  {replyPicturePreview && (
                    <div className="relative ml-1 inline-block overflow-hidden rounded-xl border border-white/10">
                      <img src={replyPicturePreview} alt="Picture to send" className="h-20 w-20 object-cover" />
                      <button type="button" disabled={pending} onClick={() => setReplyPicture(null)} aria-label="Remove picture" className="absolute right-1 top-1 rounded-full bg-black/65 p-0.5 text-snow"><X size={12} /></button>
                    </div>
                  )}
                  <input type="file" ref={replyPictureInput} accept={PICTURE_TYPES.join(',')} className="hidden" aria-label="Choose a picture for your reply" onChange={e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    if (!PICTURE_TYPES.includes(file.type)) { showError('Choose a JPG, PNG, WebP or GIF picture.'); return; }
                    setReplyPicture(file);
                  }} />
                  <div className="relative flex gap-2">
                  <button type="button" disabled={pending} onClick={() => replyPictureInput.current?.click()} aria-label="Add a picture or GIF" title="Add a picture or GIF" className="h-9 w-9 shrink-0 flex items-center justify-center rounded-full text-lune-300 hover:bg-lune-500/10 disabled:opacity-40"><ImageIcon size={17} /></button>
                  <MentionSuggestions text={commentInput} caret={caret} onPick={(next, at) => {
                    setCommentInput(next);
                    setCaret(at);
                    requestAnimationFrame(() => { replyBox.current?.focus(); replyBox.current?.setSelectionRange(at, at); });
                  }} />
                  <input
                    ref={replyBox}
                    type="text"
                    value={commentInput}
                    disabled={pending}
                    maxLength={1000}
                    aria-label="Write a public reply"
                    enterKeyHint="send"
                    autoComplete="off"
                    onChange={e => { setCommentInput(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }}
                    onSelect={e => setCaret(e.currentTarget.selectionStart ?? 0)}
                    placeholder={replyTarget ? `Reply to @${replyTarget.profiles?.username ?? 'them'}` : 'Post your public reply'}
                    className="lune-input rounded-full px-4 py-2"
                  />
                  <button
                    type="submit"
                    disabled={(!commentInput.trim() && !replyPicture) || pending}
                    aria-label="Send reply"
                    className="lune-btn h-9 w-9 px-0 shrink-0"
                  >
                    <SendHorizontal size={15} />
                  </button>
                  </div>
                </form>
              ) : (
                <p className="text-xs text-white/35 px-1"><Link to="/signin" className="text-lune-300 hover:underline">Log in</Link> to reply.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {quoting && (
        <Dialog open onOpenChange={open => { if (!open) setQuoting(false); }}>
          <DialogContent className="max-w-xl overflow-hidden rounded-3xl border-white/10 p-0 glass-strong text-white">
            <DialogTitle className="sr-only">Quote this post</DialogTitle>
            <CreatePost quote={sourcePost} onPosted={() => setQuoting(false)} />
          </DialogContent>
        </Dialog>
      )}
      {isTipOpen && <TipModal isOpen onClose={() => setIsTipOpen(false)} recipient={displayUsername || 'Anonymous'} postId={isRepost && post.original_post_id ? post.original_post_id : post.id} />}
      {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}
      {sharing && <ShareToChat postId={isRepost && post.original_post_id ? post.original_post_id : post.id} onClose={() => setSharing(false)} />}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
    </article>
  );
};

export default FeedCard;
