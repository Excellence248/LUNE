import { displayNameOf } from '@/lib/names';
import { RowListSkeleton } from '@/components/lune/Skeletons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Heart, Loader2, MessageSquare, Radio, RefreshCw, Repeat2, Sparkles, UserPlus } from 'lucide-react';
import { motion } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import Layout from '@/components/lune/Layout';
import { PageHeader, EmptyState } from '@/components/lune/Brand';
import PullToRefresh from '@/components/lune/PullToRefresh';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useSocial, type Notification } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { cn } from '@/lib/utils';

type Actor = NonNullable<Notification['actor_profile']> & { id: string };
interface Group { key: string; items: Notification[]; actors: Actor[]; unread: boolean }

/**
 * Likes, reposts and replies on the same post become one line ("Darex and 4 others liked your post"), and
 * everyone who followed you on the same day becomes one line too. A group sits where its newest item is.
 */
const groupNotifications = (list: Notification[]): Group[] => {
  const groups = new Map<string, Group>();
  for (const notif of list) {
    const key = notif.type === 'follow' ? `follow:${new Date(notif.created_at).toDateString()}` : notif.type === 'bell_story' ? `bell_story:${notif.actor_id}:${new Date(notif.created_at).toDateString()}` : notif.post_id ? `${notif.type}:${notif.post_id}` : `${notif.type}:${notif.id}`;
    const group = groups.get(key) ?? { key, items: [], actors: [], unread: false };
    group.items.push(notif);
    if (!notif.read) group.unread = true;
    if (notif.actor_profile && !group.actors.some(actor => actor.id === notif.actor_id)) group.actors.push({ ...notif.actor_profile, id: notif.actor_id });
    groups.set(key, group);
  }
  return [...groups.values()];
};

const NotificationList = () => {
  const {
    notifications, unreadCount, notificationsLoading, notificationsError, notificationsReady,
    notificationsHasMore, notificationsLoadingMore, markingNotificationsRead,
    refreshNotifications, loadMoreNotifications, markNotificationsAsRead,
  } = useSocial();
  const [readError, setReadError] = useState('');
  const acknowledged = useRef(false);
  const groups = useMemo(() => groupNotifications(notifications), [notifications]);

  useEffect(() => {
    if (!notificationsReady || acknowledged.current) return;
    acknowledged.current = true;
    const visibleUnread = notifications.filter(row => !row.read).map(row => row.id);
    if (visibleUnread.length) void markNotificationsAsRead(visibleUnread).catch(error => setReadError(error instanceof Error ? error.message : 'Notifications could not be marked read. Please retry.'));
  }, [notificationsReady, notifications, markNotificationsAsRead]);

  const markAll = async () => {
    setReadError('');
    try { await markNotificationsAsRead(); }
    catch (error) { setReadError(error instanceof Error ? error.message : 'Notifications could not be marked read. Please retry.'); }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'like': return <Heart className="fill-pink-400 text-pink-400" size={12} />;
      case 'repost': return <Repeat2 className="text-emerald-400" size={12} />;
      case 'reply': return <MessageSquare className="text-sky-400" size={12} />;
      case 'bell_post': return <Bell className="fill-amber-300 text-amber-300" size={12} />;
      case 'bell_story': return <Sparkles className="text-amber-300" size={12} />;
      case 'bell_live': return <Radio className="text-red-400" size={12} />;
      default: return <UserPlus className="text-lune-300" size={12} />;
    }
  };
  const getMessage = (type: string) => {
    switch (type) {
      case 'like': return 'liked your post';
      case 'repost': return 'reposted your post';
      case 'reply': return 'replied to your post';
      case 'bell_post': return 'posted';
      case 'bell_story': return 'added to their story';
      case 'bell_live': return 'is live now';
      default: return 'started following you';
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/45" aria-live="polite">{notificationsReady ? `${unreadCount} unread` : 'Loading your activity…'}</p>
        <div className="flex items-center gap-2">
          <PullToRefresh onRefresh={refreshNotifications} />
          <Button variant="ghost" size="icon" disabled={notificationsLoading} aria-label="Refresh notifications" onClick={() => void refreshNotifications()}><RefreshCw size={17} className={notificationsLoading ? 'animate-spin' : ''} /></Button>
          <Button variant="outline" disabled={!notificationsReady || !unreadCount || markingNotificationsRead} onClick={markAll} className="rounded-full border-white/10">
            {markingNotificationsRead ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCheck className="mr-2 h-4 w-4" />}{markingNotificationsRead ? 'Marking…' : 'Mark all read'}
          </Button>
        </div>
      </div>
      {notificationsError && <div className="space-y-2 rounded-xl border border-red-400/20 bg-red-400/10 p-3"><p role="alert" className="text-sm text-red-200">{notificationsError}</p><Button variant="outline" size="sm" disabled={notificationsLoading} onClick={() => void refreshNotifications()}>Retry loading</Button></div>}
      {readError && <div className="space-y-2 rounded-xl border border-red-400/20 bg-red-400/10 p-3"><p role="alert" className="text-sm text-red-200">{readError}</p><Button variant="outline" size="sm" disabled={markingNotificationsRead} onClick={markAll}>Retry marking read</Button></div>}
      {notifications.length ? (
        <div className="lune-card divide-y divide-white/[0.06] overflow-hidden">
          {groups.map((group, index) => {
            const notif = group.items[0];
            const first = group.actors[0];
            const firstPath = first?.username ? `/profile/${encodeURIComponent(first.username)}` : '/';
            // One person: their profile; several new followers: your own profile, where the Followers list is.
            const activityPath = notif.type.startsWith('bell_') && notif.link ? notif.link : notif.post_id ? `/post/${notif.post_id}` : notif.type === 'follow' && group.actors.length > 1 ? '/profile' : firstPath;
            const more = group.actors.length - 1;
            const name = (actor?: Actor) => (actor ? displayNameOf(actor, 'Someone') : 'Someone');
            return (
              <motion.div key={group.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 10) * 0.03 }} className={cn('relative flex items-start gap-3.5 px-4 py-4 transition-colors hover:bg-white/[0.02] md:px-5', group.unread && 'bg-lune-500/[0.06]')}>
                {group.unread && <span className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-lune-400" />}
                <Link to={firstPath} className="relative shrink-0" aria-label={`View ${first?.username || 'actor'} profile`}>
                  <span className={cn('flex', more > 0 && '-space-x-4')}>
                    {(group.actors.length ? group.actors.slice(0, 3) : [undefined]).map((actor, at) => (
                      <Avatar key={actor?.id ?? at} className={cn('ring-2 ring-background', more > 0 ? 'h-9 w-9' : 'h-11 w-11 ring-white/10')} style={{ zIndex: 3 - at }}>
                        <AvatarImage src={actor?.avatar_url} /><AvatarFallback className="bg-gradient-to-br from-lune-600/70 to-lune-900 text-sm text-lune-100">{actor?.username?.[0]?.toUpperCase() || 'U'}</AvatarFallback>
                      </Avatar>
                    ))}
                  </span>
                  <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full glass-strong ring-2 ring-background" style={{ zIndex: 5 }}>{getIcon(notif.type)}</span>
                </Link>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="break-words text-[15px] leading-snug text-white/70">
                    <Link to={firstPath} className="font-semibold text-white hover:underline">{name(first)}</Link>
                    {more === 1 && <>{' and '}<Link to={`/profile/${encodeURIComponent(group.actors[1].username)}`} className="font-semibold text-white hover:underline">{name(group.actors[1])}</Link></>}
                    {more > 1 && <>{' and '}<Link to={activityPath} className="font-semibold text-white hover:underline">{more} others</Link></>}
                    {' '}<Link to={activityPath} className="hover:text-white hover:underline">{getMessage(notif.type)}</Link>
                  </p>
                  <time dateTime={notif.created_at} className="mt-1 block text-xs text-white/35">{formatDistanceToNow(new Date(notif.created_at), { addSuffix: true })}</time>
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : notificationsLoading ? <RowListSkeleton count={6} label="Loading notifications" /> : <div className="lune-card"><EmptyState moon={!notificationsError} icon={Bell} title={notificationsError ? 'Activity unavailable' : 'All quiet'}>{notificationsError ? 'Retry loading your activity using the button above.' : 'No notifications yet. Interactions with your posts will show up here.'}</EmptyState></div>}
      {notificationsHasMore && <div className="text-center"><Button variant="outline" disabled={notificationsLoadingMore || notificationsLoading} onClick={() => void loadMoreNotifications()}>{notificationsLoadingMore ? 'Loading…' : 'Load older notifications'}</Button></div>}
    </div>
  );
};

const Notifications = () => {
  const { user, loading } = useWallet();
  return (
    <Layout>
      <div className="mx-auto w-full max-w-2xl">
        <PageHeader eyebrow="Your network" icon={Bell} title="Activity" description="Likes, reposts, replies, new followers, and news from people whose bell you rang." />
        {user ? <NotificationList key={user.id} /> : loading ? <div role="status" className="flex items-center justify-center gap-2 py-16 text-white/50"><Loader2 className="h-5 w-5 animate-spin" /> Checking your account…</div> : <div className="lune-card"><EmptyState icon={Bell} title="Sign in to see activity"><Link to="/signin" className="text-lune-300 hover:underline">Log in</Link> to your account. Notifications are private.</EmptyState></div>}
      </div>
    </Layout>
  );
};

export default Notifications;
