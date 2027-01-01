import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import type { PostReaction } from '@/components/lune/Reactions';
import { tap } from '@/lib/haptics';
import { pollAllowed } from '@/lib/activity';
import { useMutedWords } from '@/lib/mutedWords';
import { api, orNull, uploadImage } from '@/lib/api';
import { getMediaConfig } from '@/lib/mediaConfig';
import { MAX_PICTURES, prepareImage, uploadPictures } from '@/lib/images';
import { useWallet } from '@/context/WalletContext';
import { useAccountNotifications } from '@/hooks/useAccountNotifications';

export interface ProfileStats {
  followers: number;
  following: number;
  posts: number;
  replies: number;
  reposts: number;
  likes_given: number;
  likes_received: number;
  reposts_received: number;
}

export interface PublicProfile {
  id: string;
  username: string;
  /** The name shown as them; may be empty, in which case show the username. */
  display_name?: string;
  cover_url?: string;
  wallet_address: string | null;
  avatar_url: string;
  bio: string;
  /** Present when the profile is loaded by username. */
  stats?: ProfileStats;
  suspended?: boolean;
}

export interface Reply {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  created_at: string;
  profiles?: Pick<PublicProfile, 'username' | 'display_name' | 'avatar_url' | 'wallet_address'>;
  /** The reply this one answers, and that reply's author. */
  parent_id?: string | null;
  reply_to_username?: string | null;
  /** Who liked this reply. */
  likes?: { user_id: string }[];
  /** One picture attached to the reply. */
  image_url?: string | null;
  /** The author subscribes to the post's author (shows a supporter badge). */
  supporter?: boolean;
}

export interface Post {
  id: string;
  user_id: string;
  content: string;
  image_url?: string;
  /** Every picture on the post (up to 10), in order. Older posts list their single image here too. */
  images?: string[];
  /** A short video clip on the post (instead of pictures). */
  video_url?: string | null;
  /** For the creator's subscribers only. `locked` means you can't read it: you only see that it exists. */
  subscribers_only?: boolean;
  locked?: boolean;
  /** How many follow-up posts the author added in a thread (on the first post). */
  thread_count?: number;
  thread_root_id?: string | null;
  thread_position?: number;
  community?: { id: string; slug: string; name: string } | null;
  /** The post this one quotes, shown as a small preview inside it. */
  quote_of?: string | null;
  quote?: { id: string; user_id: string; content: string; created_at: string; images: string[]; profiles?: Pick<PublicProfile, 'username' | 'display_name' | 'avatar_url' | 'wallet_address'> } | null;
  quote_count?: number;
  /** A poll on this post: its options, when it closes, and every vote (one per member). */
  poll?: { options: string[]; closes_at: string; votes: { user_id: string; option: number }[] } | null;
  /** In lists, how many replies there are (only the newest is sent; the rest load when opened). */
  reply_count?: number;
  /** When the author last edited the text (within 15 minutes of posting). */
  edited_at?: string | null;
  /** On a profile: this is the member's pinned post. */
  pinned?: boolean;
  created_at: string;
  post_type?: 'post' | 'repost';
  repost_content?: string;
  repost_username?: string;
  original_post_id?: string;
  profiles?: Pick<PublicProfile, 'username' | 'display_name' | 'avatar_url' | 'wallet_address'>;
  /** Every reaction on the post: a like, or Love / Haha / Wow / Sad / Angry. */
  likes?: { user_id: string; kind?: PostReaction }[];
  reposts?: { user_id: string }[];
  replies?: Reply[];
  /** How many times members have seen the post. */
  views?: number;
}

export interface Notification {
  id: string;
  user_id: string;
  actor_id: string;
  type: 'like' | 'repost' | 'reply' | 'follow' | 'bell_post' | 'bell_story' | 'bell_live';
  post_id?: string;
  /** Where a story or live notification leads, inside the app. */
  link?: string | null;
  read: boolean;
  created_at: string;
  actor_profile?: { username: string; display_name?: string; avatar_url: string };
}

/** Something a member can report: a post, a reply or a profile. `label` describes it in the dialog. */
export interface ReportTarget {
  type: 'post' | 'reply' | 'profile' | 'story' | 'message' | 'group_message' | 'article';
  id: string;
  label?: string;
}

export interface PostPart { content: string; images: File[]; /** Only on the first part. */ video?: File | null }

export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const MAX_VIDEO_BYTES = 4 * 1024 * 1024; // the baseline; the server allows more once large videos are on (see mediaConfig)

interface SocialContextType {
  posts: Post[];
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  feedError: string | null;
  liveStatus: 'connecting' | 'live' | 'offline';
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => Promise<void>;
  notificationsLoading: boolean;
  notificationsError: string | null;
  notificationsReady: boolean;
  notificationsHasMore: boolean;
  notificationsLoadingMore: boolean;
  markingNotificationsRead: boolean;
  refreshNotifications: () => Promise<void>;
  loadMoreNotifications: () => Promise<void>;
  refreshFeed: () => Promise<void>;
  addPost: (content: string, image?: File) => Promise<void>;
  /** Publishes a post, or a thread when there is more than one part, with up to 10 pictures each. */
  publish: (parts: PostPart[], options?: { subscribersOnly?: boolean; community?: string; quoteOf?: string; poll?: { options: string[]; hours: number }; onProgress?: (done: number, total: number) => void; /** ISO time: check now, publish then. Resolves to null. */ publishAt?: string }) => Promise<Post | null>;
  /** Your private saved posts. */
  isBookmarked: (postId: string) => boolean;
  toggleBookmark: (postId: string) => Promise<boolean>;
  toggleLike: (postId: string) => Promise<boolean>;
  /** Reacts to a post (replacing your earlier reaction), or takes your reaction back with null. */
  reactToPost: (postId: string, kind: PostReaction | null) => Promise<PostReaction | null>;
  toggleRepost: (postId: string) => Promise<boolean>;
  addComment: (postId: string, content: string, parentId?: string | null, picture?: File | null) => Promise<Reply>;
  followUser: (targetUserId: string) => Promise<void>;
  unfollowUser: (targetUserId: string) => Promise<void>;
  isFollowing: (targetUserId: string) => boolean;
  searchUsers: (query: string) => Promise<PublicProfile[]>;
  getProfileByUsername: (username: string) => Promise<PublicProfile | null>;
  followingCount: number;
  followingLoading: boolean;
  followingError: string | null;
  refreshFollowing: () => Promise<void>;
  markNotificationsAsRead: (ids?: string[]) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  deleteReply: (postId: string, replyId: string) => Promise<void>;
  report: (target: ReportTarget, reason: string, details: string) => Promise<void>;
  isBlocked: (profileId: string) => boolean;
  blockUser: (profileId: string) => Promise<void>;
  unblockUser: (profileId: string) => Promise<void>;
}

const SocialContext = createContext<SocialContextType | undefined>(undefined);
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const SocialProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useWallet();
  const userId = user?.id;
  const currentUserId = useRef(userId);
  currentUserId.current = userId;
  const {
    notifications, unreadCount, notificationsLoading, notificationsError, notificationsReady,
    notificationsHasMore, notificationsLoadingMore, markingNotificationsRead,
    refreshNotifications, loadMoreNotifications, markNotificationsAsRead,
  } = useAccountNotifications(userId);
  const [posts, setPosts] = useState<Post[]>([]);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const mutedWords = useMutedWords(userId);
  const [bookmarkIds, setBookmarkIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  // Neon has no change stream: the feed polls, so the status reads "Auto-refresh".
  const liveStatus = 'offline' as const;
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [followingError, setFollowingError] = useState<string | null>(null);
  const followingRequest = useRef(0);
  const visibleCount = useRef(50);
  const loadedCount = useRef(50);
  const loadingMoreRef = useRef(false);
  const postingUsers = useRef(new Set<string>());
  const requestNumber = useRef(0);
  const feedVersion = useRef<{ v: string; limit: number } | null>(null);
  const busyRelations = useRef(new Set<string>());

  const fetchPosts = useCallback(async () => {
    const request = ++requestNumber.current;
    const limit = visibleCount.current;
    try {
      // Send the fingerprint of what we already show: an unchanged feed comes back as { unchanged: true }.
      const known = feedVersion.current && feedVersion.current.limit === limit ? `&v=${feedVersion.current.v}` : '';
      const data = await api<{ items?: Post[]; hasMore?: boolean; unchanged?: boolean; v?: string }>(`/api/posts?limit=${limit}${known}`);
      if (request !== requestNumber.current) return;
      loadedCount.current = limit;
      if (data.v) feedVersion.current = { v: data.v, limit };
      if (!data.unchanged) {
        setHasMore(!!data.hasMore);
        setPosts(data.items ?? []);
      }
      setFeedError(null);
    } catch {
      if (request === requestNumber.current) setFeedError('The public feed could not be refreshed. Your loaded posts are still available. Please retry.');
    } finally {
      if (request === requestNumber.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPosts();
    const interval = setInterval(() => { if (pollAllowed()) void fetchPosts(); }, 45000);
    const onVisible = () => { if (document.visibilityState === 'visible') fetchPosts(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchPosts, userId]);

  const fetchFollowing = useCallback(async () => {
    if (!userId) return;
    const request = ++followingRequest.current;
    setFollowingLoading(true);
    try {
      const data = await api<string[]>('/api/me/follows');
      if (currentUserId.current !== userId || request !== followingRequest.current) return;
      setFollowingIds(data);
      setFollowingError(null);
    } catch {
      if (currentUserId.current === userId && request === followingRequest.current) setFollowingError('Your following status could not be loaded. Please retry.');
    } finally {
      if (currentUserId.current === userId && request === followingRequest.current) setFollowingLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    followingRequest.current += 1;
    setFollowingIds([]);
    setFollowingError(null);
    setFollowingLoading(false);
    if (!userId) return;
    void fetchFollowing();
    const interval = setInterval(() => { if (pollAllowed()) void fetchFollowing(); }, 120000);
    return () => { followingRequest.current += 1; clearInterval(interval); };
  }, [userId, fetchFollowing]);

  useEffect(() => {
    setBlockedIds([]);
    setBookmarkIds([]);
    if (!userId) return;
    let active = true;
    api<string[]>('/api/me/blocks').then(ids => { if (active && currentUserId.current === userId) setBlockedIds(ids); }).catch(() => undefined);
    api<string[]>('/api/me/bookmarks?ids=1').then(ids => { if (active && currentUserId.current === userId) setBookmarkIds(ids); }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);

  const loadMore = async () => {
    if (loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    visibleCount.current = loadedCount.current + 50;
    try { await fetchPosts(); } finally { loadingMoreRef.current = false; setLoadingMore(false); }
  };

  const requireAccount = () => {
    if (!userId || currentUserId.current !== userId) throw new Error('Log in to join the conversation.');
    return userId;
  };

  const addPost = async (content: string, image?: File) => {
    const author = requireAccount();
    const text = content.trim();
    if (text.length > 2000) throw new Error('Posts must be 2,000 characters or fewer.');
    if (!text && !image) throw new Error('Write something or attach an image.');
    if (postingUsers.current.has(author)) throw new Error('Your post is already being saved.');
    postingUsers.current.add(author);
    try {
      let imageUrl: string | undefined;
      if (image) {
        if (!IMAGE_TYPES.includes(image.type) || image.size > 4 * 1024 * 1024) throw new Error('Choose a JPG, PNG, WebP, or GIF image up to 4MB.');
        imageUrl = await uploadImage(image);
      }
      if (currentUserId.current !== author) throw new Error('Your account changed while posting. Log in and try again.');
      const post = await api<Post>('/api/posts', { method: 'POST', body: { content: text, image_url: imageUrl } });
      requestNumber.current += 1;
      setPosts(previous => [post, ...previous.filter(row => row.id !== post.id)].slice(0, visibleCount.current));
      setLoading(false);
      await fetchPosts();
    } finally {
      postingUsers.current.delete(author);
    }
  };

  const publish: SocialContextType['publish'] = async (parts, options = {}) => {
    const author = requireAccount();
    if (!parts.length || parts.length > 10) throw new Error('A thread has 1 to 10 posts.');
    parts.forEach((part, index) => {
      const label = parts.length > 1 ? ` (post ${index + 1})` : '';
      if (part.content.trim().length > 2000) throw new Error(`Posts must be 2,000 characters or fewer${label}.`);
      if (part.images.length > MAX_PICTURES) throw new Error(`A post can have up to ${MAX_PICTURES} pictures${label}.`);
      if (index > 0 && part.video) throw new Error('Only the first post of a thread can have a video.');
      if (part.video && part.images.length) throw new Error('A post can have pictures or a video, not both.');
      if (part.video && !VIDEO_TYPES.includes(part.video.type)) throw new Error('Choose an MP4, WebM or MOV video.');
      if (!part.content.trim() && !part.images.length && !part.video) throw new Error(`Write something or attach a picture${label}.`);
    });
    if (postingUsers.current.has(author)) throw new Error('Your post is already being saved.');
    postingUsers.current.add(author);
    try {
      if (parts[0].video) {
        const { maxVideoBytes } = await getMediaConfig();
        if (parts[0].video.size > maxVideoBytes) throw new Error(`Videos must be ${Math.round(maxVideoBytes / 1048576)} MB or smaller.`);
      }
      const files = await Promise.all(parts.flatMap(part => part.images).map(prepareImage));
      let done = 0;
      options.onProgress?.(0, files.length);
      const urls = await uploadPictures(files, count => { done = count; options.onProgress?.(done, files.length); });
      const video = parts[0].video ? await uploadImage(parts[0].video) : undefined;
      let cursor = 0;
      const body = { video, parts: parts.map(part => ({ content: part.content.trim(), images: urls.slice(cursor, cursor += part.images.length) })), community: options.community, quote_of: options.quoteOf, poll: options.poll, publish_at: options.publishAt, subscribers_only: options.subscribersOnly || undefined };
      if (currentUserId.current !== author) throw new Error('Your account changed while posting. Log in and try again.');
      if (options.publishAt) { await api('/api/posts', { method: 'POST', body }); return null; }
      const post = await api<Post>('/api/posts', { method: 'POST', body });
      if (!options.community) {
        requestNumber.current += 1;
        setPosts(previous => [post, ...previous.filter(row => row.id !== post.id)].slice(0, visibleCount.current));
        setLoading(false);
        await fetchPosts();
      }
      return post;
    } finally {
      postingUsers.current.delete(author);
    }
  };

  const toggleRelation = async (table: 'likes' | 'reposts', postId: string): Promise<boolean> => {
    const author = requireAccount();
    const key = `${table}:${author}:${postId}`;
    if (busyRelations.current.has(key)) throw new Error('This action is already being saved.');
    busyRelations.current.add(key);
    try {
      // The server toggles and reports the new state, so posts outside the feed work too.
      const { active } = await api<{ active: boolean }>(`/api/posts/${postId}/${table === 'likes' ? 'like' : 'repost'}`, { method: 'POST', body: {} });
      if (currentUserId.current !== author) throw new Error('Your account changed. Log in and try again.');
      requestNumber.current += 1;
      setPosts(previous => previous.map(post => post.id === postId ? {
        ...post,
        [table]: [...(post[table] || []).filter(row => row.user_id !== author), ...(active ? [{ user_id: author }] : [])],
      } : post));
      if (active) tap();
      await fetchPosts();
      return active;
    } finally { busyRelations.current.delete(key); }
  };

  const reactToPost = async (postId: string, kind: PostReaction | null): Promise<PostReaction | null> => {
    const author = requireAccount();
    const key = `likes:${author}:${postId}`;
    if (busyRelations.current.has(key)) throw new Error('This action is already being saved.');
    busyRelations.current.add(key);
    try {
      const result = await api<{ active: boolean; kind: PostReaction | null }>(`/api/posts/${postId}/like`, { method: 'POST', body: kind ? { kind } : { active: false } });
      if (currentUserId.current !== author) throw new Error('Your account changed. Log in and try again.');
      requestNumber.current += 1;
      setPosts(previous => previous.map(post => post.id === postId ? {
        ...post,
        likes: [...(post.likes || []).filter(row => row.user_id !== author), ...(result.kind ? [{ user_id: author, kind: result.kind }] : [])],
      } : post));
      await fetchPosts();
      return result.kind;
    } finally { busyRelations.current.delete(key); }
  };

  const addComment = async (postId: string, content: string, parentId?: string | null, picture?: File | null): Promise<Reply> => {
    const author = requireAccount();
    const text = content.trim();
    if (text.length > 1000 || (!text && !picture)) throw new Error('Replies must contain 1–1,000 characters or a picture.');
    const key = `reply:${author}:${postId}`;
    if (busyRelations.current.has(key)) throw new Error('Your reply is already being saved.');
    busyRelations.current.add(key);
    try {
      const image = picture ? await uploadImage(await prepareImage(picture)) : undefined;
      const reply = await api<Reply>(`/api/posts/${postId}/replies`, { method: 'POST', body: { content: text, ...(parentId ? { parent_id: parentId } : {}), ...(image ? { image_url: image } : {}) } });
      requestNumber.current += 1;
      setPosts(previous => previous.map(post => post.id === postId ? { ...post, replies: [...(post.replies || []).filter(row => row.id !== reply.id), reply] } : post));
      await fetchPosts();
      return reply;
    } finally { busyRelations.current.delete(key); }
  };

  const followUser = async (targetUserId: string) => {
    const author = requireAccount();
    if (author === targetUserId) return;
    const key = `follow:${author}:${targetUserId}`;
    if (busyRelations.current.has(key)) return;
    busyRelations.current.add(key);
    try {
      await api(`/api/follows/${targetUserId}`, { method: 'POST', body: { active: true } });
      tap();
      if (currentUserId.current !== author) return;
      followingRequest.current += 1;
      setFollowingLoading(false);
      setFollowingError(null);
      setFollowingIds(previous => previous.includes(targetUserId) ? previous : [...previous, targetUserId]);
    } finally {
      busyRelations.current.delete(key);
    }
  };
  const unfollowUser = async (targetUserId: string) => {
    const author = requireAccount();
    const key = `follow:${author}:${targetUserId}`;
    if (busyRelations.current.has(key)) return;
    busyRelations.current.add(key);
    try {
      await api(`/api/follows/${targetUserId}`, { method: 'POST', body: { active: false } });
      if (currentUserId.current !== author) return;
      followingRequest.current += 1;
      setFollowingLoading(false);
      setFollowingError(null);
      setFollowingIds(previous => previous.filter(id => id !== targetUserId));
    } finally {
      busyRelations.current.delete(key);
    }
  };

  const deletePost = async (postId: string) => {
    requireAccount();
    await api(`/api/posts/${postId}`, { method: 'DELETE' });
    requestNumber.current += 1;
    setPosts(previous => previous.filter(post => post.id !== postId));
    await fetchPosts();
  };

  const deleteReply = async (postId: string, replyId: string) => {
    requireAccount();
    await api(`/api/replies/${replyId}`, { method: 'DELETE' });
    requestNumber.current += 1;
    setPosts(previous => previous.map(post => post.id === postId ? { ...post, replies: (post.replies || []).filter(reply => reply.id !== replyId) } : post));
    await fetchPosts();
  };

  const report = async (target: ReportTarget, reason: string, details: string) => {
    requireAccount();
    await api('/api/reports', { method: 'POST', body: { target_type: target.type, target_id: target.id, reason, details } });
  };

  const setBlocked = async (profileId: string, active: boolean) => {
    const author = requireAccount();
    await api(`/api/blocks/${profileId}`, { method: 'POST', body: { active } });
    if (currentUserId.current !== author) return;
    setBlockedIds(previous => active ? [...previous.filter(id => id !== profileId), profileId] : previous.filter(id => id !== profileId));
    // Blocking ends follows both ways.
    if (active) setFollowingIds(previous => previous.filter(id => id !== profileId));
  };

  const searchUsers = useCallback(async (query: string): Promise<PublicProfile[]> => {
    const term = query.trim().replace(/^@/, '');
    if (!term || term.length > 64) return [];
    return api<PublicProfile[]>(`/api/profiles?q=${encodeURIComponent(term)}`);
  }, []);

  const getProfileByUsername = useCallback(async (username: string): Promise<PublicProfile | null> => {
    return orNull(api<PublicProfile>(`/api/profiles/${encodeURIComponent(username)}`));
  }, []);

  return (
    <SocialContext.Provider value={{
      // Posts from members you blocked are hidden everywhere the feed is shown.
      // Posts with a word you muted are hidden too (never your own).
      posts: blockedIds.length || mutedWords.words.length ? posts.filter(post => !blockedIds.includes(post.user_id) && !mutedWords.hides(post)) : posts, notifications, unreadCount,
      loading, feedError, liveStatus, hasMore, loadingMore, loadMore,
      notificationsLoading, notificationsError, notificationsReady,
      notificationsHasMore, notificationsLoadingMore, markingNotificationsRead,
      refreshNotifications, loadMoreNotifications, refreshFeed: fetchPosts, addPost, publish,
      toggleLike: postId => toggleRelation('likes', postId), reactToPost, toggleRepost: postId => toggleRelation('reposts', postId),
      addComment, followUser, unfollowUser, isFollowing: targetUserId => followingIds.includes(targetUserId),
      followingCount: followingIds.length, followingLoading, followingError, refreshFollowing: fetchFollowing,
      searchUsers, getProfileByUsername, markNotificationsAsRead,
      deletePost, deleteReply, report,
      isBlocked: profileId => blockedIds.includes(profileId),
      isBookmarked: postId => bookmarkIds.includes(postId),
      toggleBookmark: async postId => {
        requireAccount();
        const { active } = await api<{ active: boolean }>(`/api/posts/${postId}/bookmark`, { method: 'POST', body: {} });
        if (active) tap();
        setBookmarkIds(previous => (active ? [...previous.filter(id => id !== postId), postId] : previous.filter(id => id !== postId)));
        return active;
      },
      blockUser: profileId => setBlocked(profileId, true), unblockUser: profileId => setBlocked(profileId, false),
    }}>
      {children}
    </SocialContext.Provider>
  );
};

export const useSocial = () => {
  const context = useContext(SocialContext);
  if (!context) throw new Error('useSocial must be used within a SocialProvider');
  return context;
};
