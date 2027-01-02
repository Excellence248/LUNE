import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArrowLeft, BellOff, Check, CheckCheck, ChevronDown, Copy, CornerUpLeft, EllipsisVertical, Flag, Forward, ImagePlus, Info, Languages, Loader2, MessageCircle, Mic, MoreHorizontal, Palette, Pencil, Phone, Pin, Search, SendHorizontal, Smile, Star, Trash2, Users, Video, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import ShareToChat from '@/components/lune/ShareToChat';
import { GroupAvatar, GroupInfoDialog, NewGroupDialog, type GroupMember, type GroupSummary } from '@/components/lune/GroupDialogs';
import ConfirmDialog, { type Confirm } from '@/components/lune/ConfirmDialog';
import { Lightbox } from '@/components/lune/ImageGrid';
import { prepareImage, PICTURE_TYPES } from '@/lib/images';
import { showError, showSuccess } from '@/utils/toast';
import { copyText } from '@/lib/clipboard';
import { differenceInDays, format, isSameDay, isToday, isYesterday } from 'date-fns';
import Layout from '@/components/lune/Layout';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { EmptyState } from '@/components/lune/Brand';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import AppearancePanel from '@/components/lune/AppearancePanel';
import VoiceBubble from '@/components/lune/VoiceBubble';
import ReportDialog from '@/components/lune/ReportDialog';
import { useSocial, type PublicProfile, type ReportTarget } from '@/context/SocialContext';
import { useCall } from '@/context/CallContext';
import { useWallet } from '@/context/WalletContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { announceMessagesChanged } from '@/hooks/useUnreadMessages';
import { useVisualViewport } from '@/hooks/useVisualViewport';
import { useVoiceRecorder, type Recording } from '@/hooks/useVoiceRecorder';
import { ApiError, api, uploadChatImage, uploadVoice } from '@/lib/api';
import { DEFAULT_CHAT_PRESET, DOODLES_URL, backgroundCss, useAppearance, useIsPortrait } from '@/lib/appearance';
import { useThemeChoice } from '@/lib/theme';
import { pollAllowed } from '@/lib/activity';
import { displayNameOf } from '@/lib/names';
import { useFeatures } from '@/lib/features';
import { allowChatTranslate, chatTranslateAllowed, hasWords, languageName, translateText, type Translation } from '@/lib/translate';
import { cn } from '@/lib/utils';
import { gesture, useSwipeTabs } from '@/lib/gestures';

interface Conversation {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  last_content: string;
  last_sender_id: string;
  last_at: string;
  last_read?: boolean;
  unread: number;
  /** Your own settings for this chat (only you see them). */
  pinned?: boolean; muted?: boolean; archived?: boolean;
}

interface ThreadMember { id: string; username: string; display_name: string; avatar_url: string; blocked: boolean }
interface ThreadMessage {
  id: string; sender_id: string; kind: 'text' | 'voice' | 'image' | 'system'; content: string; created_at: string; read_at?: string | null;
  /** Picture messages: the picture (the text is its caption). Deleted messages come back blank with deleted = true. */
  image_id?: string | null; deleted?: boolean;
  /** Emoji reactions, one per member. */
  reactions?: { emoji: string; user_id: string }[];
  reply_image?: boolean; reply_deleted?: boolean;
  /** Voice messages only: the recording, its length and the waveform to draw. */
  voice_id?: string | null; duration_ms?: number | null; peaks?: number[] | null;
  /** Replies only: the message this one answers, with its text and author (empty text + reply_voice = a voice message). */
  reply_to_id?: string | null; reply_sender_id?: string | null; reply_content?: string | null; reply_voice?: boolean;
  /** Set when the sender edited the text; forwarded copies are labelled. */
  edited_at?: string | null; forwarded?: boolean;
  /** Group chats: who sent it (so the name can be shown above the bubble). */
  sender_name?: string; sender_username?: string;
}
interface Features { voice: boolean; replies: boolean; images?: boolean; deletes?: boolean; reactions?: boolean; edits?: boolean }
interface Presence { typing: boolean; online: boolean; last_seen_at: string | null }
interface ChatSettings { pinned: boolean; muted: boolean; archived: boolean }
interface StarredItem { id: string; content: string; created_at: string; sender_id: string; peer_id: string; username: string; display_name: string; avatar_url: string }
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥'];
interface ThreadData { member: ThreadMember; messages: ThreadMessage[]; features: Features; unreadIds: string[]; presence?: Presence | null; starredIds?: string[]; settings?: ChatSettings | null }
const EDIT_WINDOW_MS = 15 * 60 * 1000;

/** "last seen 14:03" (today), "last seen yesterday 14:03", like WhatsApp but short enough for a phone header. */
const lastSeenLabel = (iso: string) => {
  const date = new Date(iso);
  if (isToday(date)) return `last seen ${format(date, 'p')}`;
  if (isYesterday(date)) return `last seen yesterday ${format(date, 'p')}`;
  return `last seen ${format(date, differenceInDays(new Date(), date) < 7 ? "EEEE 'at' p" : 'd MMM yyyy')}`;
};

const MAX_LENGTH = 2000;
const EMOJIS = ['😀', '😂', '🥰', '😍', '😘', '😎', '🤩', '🥳', '😭', '😡', '🤔', '😴', '👍', '👎', '🙏', '👏', '🙌', '🤝', '👀', '🔥', '💜', '❤️', '💯', '🎉', '🌙', '⭐', '✨', '💫', '🌠', '🚀', '🪐', '☄️', '🌌', '🛸', '👽', '🧑‍🚀'];

// ---------------------------------------------------------------------------------------------
// Opening a conversation should feel instant: remember recent ones (per signed-in member), and warm one
// up when you hover or touch it. A warm-up is a "peek": it never marks anything as read.
const threadCache = new Map<string, { at: number; data: ThreadData }>();
const warming = new Set<string>();
const cacheKey = (me: string, peer: string) => `${me}:${peer}`;
const remember = (me: string, peer: string, data: ThreadData) => {
  threadCache.set(cacheKey(me, peer), { at: Date.now(), data });
  if (threadCache.size > 24) threadCache.delete(threadCache.keys().next().value as string);
};
const warmThread = (me: string, peer: string) => {
  const key = cacheKey(me, peer);
  const hit = threadCache.get(key);
  if ((hit && Date.now() - hit.at < 20_000) || warming.has(key)) return;
  warming.add(key);
  api<ThreadData>(`/api/messages/${peer}?peek=1`)
    .then(data => { if (!threadCache.has(key) || Date.now() - (threadCache.get(key)?.at ?? 0) > 20_000) remember(me, peer, data); })
    .catch(() => undefined)
    .finally(() => warming.delete(key));
};

/** One tick = sent, two = read (as in Telegram). */
const Ticks = ({ read, className }: { read: boolean; className?: string }) =>
  read ? <CheckCheck aria-label="Read" className={cn('h-[15px] w-[15px] text-sky-200', className)} /> : <Check aria-label="Sent" className={cn('h-[15px] w-[15px]', className)} />;

/** The chat wallpaper: a space scene (yours or Nebula), the faint doodle pattern, and a dimming layer for readability. */
const ChatWallpaper = () => {
  const { chat, chatDim, doodles } = useAppearance();
  const portrait = useIsPortrait();
  const { shown } = useThemeChoice();
  // In light mode the standard wallpaper is a soft lilac sky instead of the night scene (a picture you chose is kept).
  const lightSky = shown === 'light' && chat.kind === 'default';
  const css = lightSky ? 'linear-gradient(160deg, #efe8ff 0%, #f7f4ff 50%, #e8eeff 100%)' : backgroundCss(chat, DEFAULT_CHAT_PRESET, portrait);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" style={{ background: css ?? undefined }}>
      {!lightSky && <div className="absolute inset-0 bg-black" style={{ opacity: chat.kind === 'default' ? 0.18 : chatDim }} />}
      {doodles && <div className="absolute inset-0 opacity-[0.075]" style={{ backgroundImage: `url(${DOODLES_URL})`, backgroundSize: '360px 360px' }} />}
    </div>
  );
};

const AppearanceButton = () => (
  <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" size="icon" aria-label="Change backgrounds" title="Backgrounds" className="h-9 w-9 rounded-full text-white/75 hover:text-white"><Palette size={18} /></Button>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl border-white/10 glass-strong text-white sm:max-w-xl">
      <DialogHeader>
        <DialogTitle className="font-display text-2xl">Backgrounds</DialogTitle>
        <DialogDescription>Choose a space scene for the app and your chats, or use your own picture.</DialogDescription>
      </DialogHeader>
      <AppearancePanel />
    </DialogContent>
  </Dialog>
);

const Person = ({ member, size = 'h-10 w-10' }: { member: { username: string; display_name?: string; avatar_url: string }; size?: string }) => (
  <Avatar className={cn(size, 'shrink-0 ring-1 ring-white/10')}>
    <AvatarImage src={member.avatar_url} className="object-cover" />
    <AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 font-semibold text-snow">{displayNameOf(member)[0]?.toUpperCase() || 'U'}</AvatarFallback>
  </Avatar>
);

/** "9:41 AM" today, "Yesterday", the weekday this week, otherwise "12 Nov". */
const listTime = (iso: string) => {
  const date = new Date(iso);
  if (isToday(date)) return format(date, 'p');
  if (isYesterday(date)) return 'Yesterday';
  return differenceInDays(new Date(), date) < 7 ? format(date, 'EEE') : format(date, 'd MMM');
};

/** Left pane: search, All/Unread, and your conversations. */
const ConversationList = ({ conversations, groups, groupsAvailable, loading, error, activeUsername, activeGroupId, myId, onRetry }: {
  conversations: Conversation[]; groups: GroupSummary[]; groupsAvailable: boolean; loading: boolean; error: string; activeUsername?: string; activeGroupId?: string; myId: string; onRetry: () => void;
}) => {
  const { searchUsers } = useSocial();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'starred' | 'archived'>('all');
  const [starred, setStarred] = useState<StarredItem[] | null>(null);
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const term = query.trim().replace(/^@/, '');
  const unreadCount = conversations.filter(conversation => conversation.unread > 0 && !conversation.archived).length + groups.filter(group => group.unread > 0).length;
  const archivedCount = conversations.filter(conversation => conversation.archived).length;
  // Swipe sideways across the list to move between All, Unread, Starred (and Archived when there are any).
  const listRef = useRef<HTMLDivElement>(null);
  const filters = ['all', 'unread', 'starred', ...(archivedCount || filter === 'archived' ? ['archived'] as const : [])] as const;
  const moveFilter = (by: number) => {
    const next = filters[filters.indexOf(filter) + by];
    if (next) setFilter(next);
  };
  useSwipeTabs(listRef, () => moveFilter(1), () => moveFilter(-1), !term);
  // Archived chats leave the main list (and Unread) until you unarchive them, like WhatsApp.
  const shown = filter === 'archived' ? conversations.filter(conversation => conversation.archived)
    : conversations.filter(conversation => !conversation.archived && (filter !== 'unread' || conversation.unread > 0));
  // Groups sit among the one-to-one chats by time of the last message; pinned chats stay on top.
  const entries = useMemo(() => {
    const shownGroups = filter === 'archived' || filter === 'starred' ? [] : groups.filter(group => filter !== 'unread' || group.unread > 0);
    const pinned = shown.filter(conversation => conversation.pinned).map(dm => ({ dm, at: dm.last_at }));
    const rest = [
      ...shown.filter(conversation => !conversation.pinned).map(dm => ({ dm, at: dm.last_at })),
      ...shownGroups.map(group => ({ group, at: group.last_at })),
    ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return [...pinned, ...rest];
  }, [shown, groups, filter]);

  useEffect(() => {
    if (filter !== 'starred') return;
    let active = true;
    api<{ items: StarredItem[] }>('/api/messages/starred').then(data => { if (active) setStarred(data.items); }).catch(() => { if (active) setStarred([]); });
    return () => { active = false; };
  }, [filter]);

  useEffect(() => {
    if (!term) { setResults([]); setSearching(false); return; }
    let active = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const found = await searchUsers(term);
        if (active) setResults(found.filter(person => person.id !== myId));
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setSearching(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [term, searchUsers, myId]);

  return (
    <div ref={listRef} className="flex min-h-0 flex-1 flex-col">
      <div className="px-4 pb-2 pt-4">
        <div className="mb-3 flex items-center justify-between">
          <h1 className="font-display text-2xl font-bold tracking-tight">Messages</h1>
          <div className="flex items-center gap-0.5">
            {groupsAvailable && <Button type="button" variant="ghost" size="icon" onClick={() => setCreating(true)} aria-label="New group" title="New group" className="h-9 w-9 rounded-full text-white/75 hover:text-white"><Users size={18} /></Button>}
            <AppearanceButton />
          </div>
          <NewGroupDialog open={creating} onClose={() => setCreating(false)} onCreated={id => { setCreating(false); onRetry(); navigate(`/messages/g/${id}`); }} />
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden="true" />
          <Input value={query} onChange={event => setQuery(event.target.value)} maxLength={64} aria-label="Find someone to message" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Search people" className="tg-pill h-11 rounded-full pl-10 text-[15px] text-white placeholder:text-white/40" />
        </div>
        {!term && (
          <div role="tablist" aria-label="Filter conversations" className="mt-3 flex gap-1.5">
            {([['all', 'All'], ['unread', 'Unread'], ['starred', 'Starred'], ...(archivedCount || filter === 'archived' ? [['archived', `Archived ${archivedCount}`]] as const : [])] as const).map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={filter === value} onClick={() => setFilter(value)}
                className={cn('rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors', filter === value ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white/80')}>
                {label}{value === 'unread' && unreadCount > 0 && <span className="ml-1.5 rounded-full bg-lune-500 px-1.5 text-[11px] font-semibold text-snow">{unreadCount}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-4 pt-1">
        {term ? (
          <ul aria-label="People" className="px-2">
            {searching && <li className="flex items-center gap-2 px-3 py-3 text-sm text-white/50"><Loader2 className="h-4 w-4 animate-spin" /> Searching…</li>}
            {!searching && !results.length && <li className="px-3 py-3 text-sm text-white/45">No one matches “{term}”.</li>}
            {results.map(person => (
              <li key={person.id}>
                <Link to={`/messages/${encodeURIComponent(person.username)}`} onClick={() => setQuery('')} onPointerEnter={() => warmThread(myId, person.id)} onFocus={() => warmThread(myId, person.id)}
                  className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-white/[0.07]">
                  <Person member={person as { username: string; display_name?: string; avatar_url: string }} size="h-12 w-12" />
                  <div className="min-w-0"><p className="truncate text-[15px] font-semibold">{displayNameOf(person)} <VerifiedBadge username={person.username} /></p><p className="truncate text-sm text-white/45">@{person.username}</p></div>
                </Link>
              </li>
            ))}
          </ul>
        ) : loading ? (
          <ul aria-hidden className="animate-pulse space-y-1 px-2">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 rounded-2xl px-3 py-2.5"><span className="h-[3.25rem] w-[3.25rem] shrink-0 rounded-full bg-white/10" /><span className="min-w-0 flex-1 space-y-2"><span className="block h-3.5 w-1/2 rounded bg-white/10" /><span className="block h-3 w-4/5 rounded bg-white/[0.07]" /></span></li>
            ))}
          </ul>
        ) : error ? (
          <div className="space-y-3 p-4"><p role="alert" className="text-sm text-red-200">{error}</p><Button size="sm" variant="outline" onClick={onRetry}>Try again</Button></div>
        ) : filter === 'starred' ? (
          starred === null ? <p className="flex items-center gap-2 px-6 py-6 text-sm text-white/50"><Loader2 className="h-4 w-4 animate-spin" />Loading starred messages…</p>
          : starred.length ? (
            <ul aria-label="Starred messages" className="space-y-0.5 px-2">
              {starred.map(item => (
                <li key={item.id}>
                  <Link to={`/messages/${encodeURIComponent(item.username)}?m=${item.id}`} className="flex items-start gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-white/[0.07]">
                    <Person member={item} size="h-10 w-10" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <p className="min-w-0 flex-1 truncate text-[14px] font-semibold">{item.sender_id === myId ? <>You<span className="font-normal text-white/45"> · to {displayNameOf(item)}</span></> : displayNameOf(item)}</p>
                        <time dateTime={item.created_at} className="shrink-0 text-xs text-white/40">{listTime(item.created_at)}</time>
                      </div>
                      <p className="line-clamp-2 text-[14px] text-white/70"><Star size={11} className="mr-1 inline fill-amber-300 text-amber-300" aria-hidden />{item.content}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="px-6 py-10 text-center text-sm leading-relaxed text-white/45">No starred messages. Hold a message and tap Star to keep it here.</p>
        ) : entries.length ? (
          <ul aria-label="Conversations" className="space-y-0.5 px-2">
            {entries.map(entry => {
              if ('group' in entry) {
                const group = entry.group;
                const open = activeGroupId === group.id;
                return (
                  <li key={`g-${group.id}`}>
                    <Link to={`/messages/g/${group.id}`} aria-current={open ? 'page' : undefined}
                      className={cn('flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors', open ? 'tg-row-active' : 'hover:bg-white/[0.07]')}>
                      <GroupAvatar size="h-[3.25rem] w-[3.25rem]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <p className="min-w-0 flex-1 truncate text-[16px] font-semibold leading-tight">{group.name}</p>
                          <time dateTime={group.last_at} className={cn('shrink-0 text-xs', open ? 'text-white/80' : group.unread ? 'font-medium text-lune-300' : 'text-white/40')}>{listTime(group.last_at)}</time>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <p className={cn('min-w-0 flex-1 truncate text-[14px]', open ? 'text-white/85' : group.unread ? 'text-white/80' : 'text-white/50')}>
                            {group.last_kind !== 'system' && <span className={open ? 'text-white' : 'text-lune-300'}>{group.last_sender_id === myId ? 'You' : group.last_sender_name}: </span>}{group.last_content}
                          </p>
                          {group.unread > 0 && <span aria-label={`${group.unread} unread`} className={cn('min-w-[1.35rem] shrink-0 rounded-full px-1.5 text-center text-[12px] font-semibold leading-[1.35rem]', open ? 'bg-white text-lune-700' : 'bg-lune-500 text-snow')}>{group.unread > 99 ? '99+' : group.unread}</span>}
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              }
              const conversation = entry.dm;
              const active = activeUsername?.toLowerCase() === conversation.username.toLowerCase();
              const mine = conversation.last_sender_id === myId;
              const warm = () => warmThread(myId, conversation.user_id);
              return (
                <li key={conversation.user_id}>
                  <Link to={`/messages/${encodeURIComponent(conversation.username)}`} aria-current={active ? 'page' : undefined}
                    onPointerEnter={warm} onFocus={warm} onTouchStart={warm}
                    className={cn('flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors', active ? 'tg-row-active' : 'hover:bg-white/[0.07]')}>
                    <Person member={conversation} size="h-[3.25rem] w-[3.25rem]" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <p className="min-w-0 flex-1 truncate text-[16px] font-semibold leading-tight">{displayNameOf(conversation)} <VerifiedBadge username={conversation.username} /></p>
                        {conversation.muted && <BellOff size={13} className="shrink-0 text-white/40" aria-label="Muted" />}
                        {conversation.pinned && <Pin size={13} className="shrink-0 rotate-45 text-white/45" aria-label="Pinned" />}
                        <time dateTime={conversation.last_at} className={cn('shrink-0 text-xs', active ? 'text-white/80' : conversation.unread ? 'font-medium text-lune-300' : 'text-white/40')}>{listTime(conversation.last_at)}</time>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <p className={cn('min-w-0 flex-1 truncate text-[14px]', active ? 'text-white/85' : conversation.unread ? 'text-white/80' : 'text-white/50')}>
                          {mine && <span className={active ? 'text-white' : 'text-lune-300'}>You: </span>}{conversation.last_content}
                        </p>
                        {conversation.unread > 0
                          ? <span aria-label={`${conversation.unread} unread`} className={cn('min-w-[1.35rem] shrink-0 rounded-full px-1.5 text-center text-[12px] font-semibold leading-[1.35rem]', active ? 'bg-white text-lune-700' : 'bg-lune-500 text-snow')}>{conversation.unread > 99 ? '99+' : conversation.unread}</span>
                          : mine && <Ticks read={!!conversation.last_read} className={cn('shrink-0', active ? 'text-white/90' : conversation.last_read ? 'text-sky-300' : 'text-white/45')} />}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-6 py-10 text-center text-sm leading-relaxed text-white/45">
            {filter === 'unread' ? 'No unread messages. You’re all caught up ✨' : filter === 'archived' ? 'No archived chats.' : 'No conversations yet. Search for someone above, or open a profile and tap Message.'}
          </p>
        )}
      </div>
    </div>
  );
};

const MINUTES_5 = 5 * 60 * 1000;
const sameRun = (a?: ThreadMessage, b?: ThreadMessage) =>
  !!a && !!b && a.sender_id === b.sender_id && isSameDay(new Date(a.created_at), new Date(b.created_at)) && new Date(b.created_at).getTime() - new Date(a.created_at).getTime() < MINUTES_5;

const dayLabel = (iso: string) => {
  const date = new Date(iso);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, date.getFullYear() === new Date().getFullYear() ? 'MMMM d' : 'MMMM d, yyyy');
};

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
const signatureOf = (list: ThreadMessage[]) => list.map(message => `${message.id}:${message.read_at ? 1 : 0}:${message.deleted ? 1 : 0}:${message.edited_at ?? ''}:${(message.reactions ?? []).map(reaction => reaction.user_id.slice(0, 4) + reaction.emoji).join('')}`).join(',');

// Web addresses in a message become links (http and https only).
const URL_PATTERN = /(https?:\/\/[^\s<>"']+)/g;
const renderText = (text: string): ReactNode[] =>
  text.split(URL_PATTERN).map((part, index) => {
    if (index % 2 === 0) return part;
    const [, url = part, trailing = ''] = /^(.*?)([.,!?;:)\]]*)$/.exec(part) ?? [];
    return (
      <Fragment key={index}>
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" onClick={event => event.stopPropagation()} className="break-all underline decoration-white/40 underline-offset-2 hover:decoration-white">{url}</a>{trailing}
      </Fragment>
    );
  });

/** One to three emoji and nothing else: shown big, without a bubble (as WhatsApp and Telegram do). */
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}[️‍\u{1F3FB}-\u{1F3FF}\p{Extended_Pictographic}]*){1,3}$/u;
const isEmojiOnly = (text: string) => EMOJI_ONLY.test(text.replace(/\s+/g, ''));

/** A round glass button, as in Telegram's floating controls. */
const CircleButton = ({ label, onClick, disabled, children, className, type = 'button' }: { label: string; onClick?: () => void; disabled?: boolean; children: ReactNode; className?: string; type?: 'button' | 'submit' }) => (
  <button type={type} onClick={onClick} disabled={disabled} aria-label={label} title={label}
    className={cn('tg-pill flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 transition-all hover:text-white active:scale-95 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lune-300', className)}>
    {children}
  </button>
);

const REPLY_SWIPE = 52;
const HOLD_MS = 420;

interface RowProps {
  message: ThreadMessage; mine: boolean; startsRun: boolean; endsRun: boolean;
  canReply: boolean; canReact: boolean; canDelete: boolean; myId: string; peerName: string; flash: boolean;
  onReply: (message: ThreadMessage) => void; onJump: (id: string) => void;
  onReact: (message: ThreadMessage, emoji: string) => void; onDelete: (message: ThreadMessage) => void; onOpenImage: (message: ThreadMessage) => void;
  /** Star, forward and edit (needs the social extras migration). */
  starred: boolean; canExtras: boolean;
  onStar: (message: ThreadMessage) => void; onForward: (message: ThreadMessage) => void; onEdit: (message: ThreadMessage) => void;
  /** In a group chat: names to show above other people's messages and in quotes, and no read ticks. */
  group?: { names: Record<string, string> };
  /** Report someone else's message to the admins. */
  onReport?: (message: ThreadMessage) => void;
}

/**
 * One message. On a touch screen, swipe it to the right to reply and hold it for its menu (reactions,
 * reply, copy, delete); with a mouse, use the buttons that appear beside it. Tapping a quote jumps to
 * the message it answers.
 */
const MessageRow = memo(({ message, mine, startsRun, endsRun, canReply: replyAllowed, canReact: reactAllowed, canDelete, myId, peerName, flash, onReply, onJump, onReact, onDelete, onOpenImage, starred, canExtras, onStar, onForward, onEdit, group, onReport }: RowProps) => {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [menu, setMenu] = useState(false);
  const [armed, setArmed] = useState(false);
  const features = useFeatures();
  const [translation, setTranslation] = useState<Translation | null>(null);
  const [askTranslate, setAskTranslate] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef({ id: -1, x: 0, y: 0, active: false, dx: 0, armed: false });
  const stopHold = () => { if (hold.current) { clearTimeout(hold.current); hold.current = null; } };
  useEffect(() => stopHold, []);

  // A deleted message is just a note that it was there: no reply, reactions or menu.
  const deleted = !!message.deleted;
  const canReply = replyAllowed && !deleted;
  const canReact = reactAllowed && !deleted;
  const mayDelete = canDelete && mine && !deleted;
  const voice = !deleted && message.kind === 'voice' && !!message.voice_id;
  const picture = !deleted && message.kind === 'image' && !!message.image_id;
  const copyable = !deleted && !voice && !!message.content;
  const canStar = canExtras && !deleted;
  const canForward = canExtras && !deleted && (message.kind === 'text' || picture);
  // Your own text messages can be edited for 15 minutes, like WhatsApp.
  const mayEdit = canExtras && mine && !deleted && message.kind === 'text' && Date.now() - new Date(message.created_at).getTime() < EDIT_WINDOW_MS;
  const canReport = !!onReport && !mine && !deleted && message.kind !== 'system';
  const hasMenu = canReply || canReact || mayDelete || copyable || canStar || canReport;
  // Room kept at the end of the text for the time (and "edited", the star, the ticks) to sit in.
  const metaRoom = `${(mine ? 4.6 : 3.4) + (message.edited_at ? 2.7 : 0) + (starred ? 0.9 : 0)}rem`;
  const bare = !deleted && !voice && !picture && !message.reply_to_id && isEmojiOnly(message.content);
  const hasQuote = !deleted && !!message.reply_to_id && (message.reply_voice || message.reply_image || message.reply_deleted || message.reply_content != null);
  const time = format(new Date(message.created_at), 'p');
  const meta = (
    <span className={cn('flex items-center gap-1 text-[11px] leading-none', bare ? 'text-white/60' : mine ? 'text-white/75' : 'text-white/45')} title={new Date(message.created_at).toLocaleString()}>
      {starred && !deleted && <Star size={10} className="fill-current" aria-label="Starred" />}
      {message.edited_at && !deleted && <span>edited</span>}
      {time}{mine && !deleted && !group && <Ticks read={!!message.read_at} />}
    </span>
  );

  // Reactions, grouped by emoji, shown as small chips on the bottom edge of the bubble.
  const grouped = useMemo(() => {
    const map = new Map<string, { count: number; mine: boolean }>();
    for (const reaction of message.reactions ?? []) {
      const entry = map.get(reaction.emoji) ?? { count: 0, mine: false };
      entry.count += 1;
      if (reaction.user_id === myId) entry.mine = true;
      map.set(reaction.emoji, entry);
    }
    return [...map.entries()];
  }, [message.reactions, myId]);
  const chips = !deleted && grouped.length > 0 && (
    <div className={cn('absolute -bottom-4 z-10 flex gap-1', mine ? 'right-2' : 'left-2')}>
      {grouped.map(([emoji, info]) => (
        <button key={emoji} type="button" disabled={!canReact} onClick={() => onReact(message, emoji)} aria-label={`${emoji} ${info.count}${info.mine ? ', yours. Tap to remove' : ''}`}
          className={cn('flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[13px] leading-none shadow-md backdrop-blur', info.mine ? 'border-lune-300/70 bg-lune-700/90' : 'border-white/15 bg-[#241c3b]/95')}>
          <span>{emoji}</span>{info.count > 1 && <span className="text-[11px] font-medium text-white/80">{info.count}</span>}
        </button>
      ))}
    </div>
  );

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!hasMenu || event.pointerType === 'mouse') return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false, dx: 0, armed: false };
    // Holding a message opens its menu, like on WhatsApp.
    stopHold();
    hold.current = setTimeout(() => { hold.current = null; drag.current.id = -1; navigator.vibrate?.(15); setMenu(true); }, gesture(HOLD_MS));
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (state.id !== event.pointerId) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.active) {
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) stopHold();
      // Clearly vertical: the member is scrolling, leave it to the browser.
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx) * 1.4) { state.id = -1; return; }
      if (dx <= 8 || dx < Math.abs(dy) * 0.9) return;
      if (!canReply) { state.id = -1; return; }
      state.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    state.dx = Math.max(0, Math.min(dx, 110));
    const nowArmed = state.dx >= gesture(REPLY_SWIPE);
    if (nowArmed !== state.armed) { state.armed = nowArmed; setArmed(nowArmed); if (nowArmed) navigator.vibrate?.(10); }
    setOffset(state.dx * 0.85);
  };
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    stopHold();
    const state = drag.current;
    if (state.id !== event.pointerId) return;
    const triggered = state.active && state.dx >= gesture(REPLY_SWIPE) && event.type !== 'pointercancel';
    state.id = -1;
    setDragging(false);
    setArmed(false);
    setOffset(0);
    if (triggered) onReply(message);
  };

  const copy = async () => {
    if (await copyText(message.content)) { setCopied(true); setTimeout(() => setCopied(false), 1400); }
    else showError('The message could not be copied.');
  };

  // Only when asked, one message at a time: chats are private.
  const canTranslate = features.translate && !mine && !deleted && !voice && hasWords(message.content);
  const translate = async () => {
    try { setTranslation(await translateText(group ? 'group' : 'message', message.id, message.edited_at ?? '')); } catch (cause) { showError(cause instanceof Error ? cause.message : 'The translation didn’t come through.'); }
  };
  const translated = translation && <span className="mt-1.5 block border-t border-white/15 pt-1.5"><span className="block text-[11.5px] text-white/55">{translation.source ? `From ${languageName(translation.source)} · ` : ''}Google</span>{translation.text}</span>;

  const actions = hasMenu && (
    <div className={cn('flex shrink-0 items-center gap-0.5 self-center [@media(pointer:coarse)]:hidden opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100', mine ? 'order-first' : 'order-last')}>
      {canReply && <button type="button" onClick={() => onReply(message)} aria-label="Reply" title="Reply" className="tg-pill flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:text-white"><CornerUpLeft size={15} /></button>}
      <button type="button" onClick={() => setMenu(true)} aria-label="More: react, star, forward, copy, delete" title="More" className="tg-pill flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:text-white"><MoreHorizontal size={16} /></button>
    </div>
  );

  const quote = hasQuote && (
    <button type="button" onClick={() => onJump(message.reply_to_id as string)}
      className={cn('mb-1 block w-full min-w-[9rem] rounded-lg border-l-[3px] px-2 py-1 text-left transition-colors', mine ? 'border-white/85 bg-black/15 hover:bg-black/25' : 'border-lune-300 bg-white/[0.06] hover:bg-white/10')}>
      <span className={cn('block truncate text-[13px] font-semibold leading-tight', mine ? 'text-white' : 'text-lune-300')}>{message.reply_sender_id === myId ? 'You' : group ? (group.names[message.reply_sender_id ?? ''] ?? 'Member') : peerName}</span>
      <span className="line-clamp-2 block text-[13px] leading-snug text-white/75">{message.reply_deleted ? '🚫 Deleted message' : message.reply_voice ? '🎤 Voice message' : message.reply_image ? `📷 ${message.reply_content || 'Photo'}` : message.reply_content}</span>
    </button>
  );

  // In a group, the first bubble of a run from someone else says who it is from.
  const senderLabel = group && !mine && startsRun && !deleted && !bare
    ? <span className="mb-0.5 block max-w-[15rem] truncate px-1 text-[13px] font-semibold text-lune-300">{message.sender_name ?? group.names[message.sender_id] ?? 'Member'}</span>
    : null;

  const bubbleShape = cn('tg-bubble relative min-w-0 rounded-[18px]', mine ? 'tg-out' : 'tg-in',
    endsRun ? (mine ? 'tg-tail-out rounded-br-[4px]' : 'tg-tail-in rounded-bl-[4px]') : (mine ? 'rounded-br-[6px]' : 'rounded-bl-[6px]'),
    !startsRun && (mine ? 'rounded-tr-[6px]' : 'rounded-tl-[6px]'));

  return (
    <div id={`msg-${message.id}`} className={cn('tg-row group/row relative flex px-2.5', mine ? 'justify-end' : 'justify-start', startsRun ? 'mt-2.5' : 'mt-[3px]', grouped.length > 0 && !deleted && 'mb-4', flash && 'tg-flash')}
      style={{ touchAction: 'pan-y' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {canReply && (
        <span aria-hidden className={cn('pointer-events-none absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-white transition-colors', armed ? 'bg-lune-500' : 'bg-white/15')}
          style={{ opacity: Math.min(1, offset / 36), transform: `translateY(-50%) scale(${0.6 + 0.4 * Math.min(1, offset / 44) + (armed ? 0.15 : 0)})` }}>
          <CornerUpLeft size={16} />
        </span>
      )}
      <div className={cn('flex max-w-[86%] items-end gap-1.5 sm:max-w-[72%]', mine ? 'flex-row' : 'flex-row')} style={{ transform: `translateX(${offset}px)`, transition: dragging ? 'none' : 'transform 0.2s ease-out' }}>
        {mine && actions}
        {deleted ? (
          <div className={cn(bubbleShape, 'px-3 pb-[7px] pt-[7px] text-[14.5px] italic leading-[1.35] text-white/55')}>
            🚫 This message was deleted
            <span aria-hidden className="inline-block h-0 w-[3.4rem]" />
            <span className="absolute bottom-[5px] right-2.5">{meta}</span>
          </div>
        ) : bare ? (
          <div className="relative px-1">
            <div className="text-[2.7rem] leading-[1.15]">{message.content}</div>
            <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>{meta}</div>
            {chips}
          </div>
        ) : (
          <div className={cn(bubbleShape, voice ? 'px-3 pb-1.5 pt-2.5' : picture ? 'p-1' : 'selectable whitespace-pre-wrap break-words px-3 pb-[7px] pt-[7px] text-[15.5px] leading-[1.35]')}>
            {message.forwarded && <span className={cn('flex items-center gap-1 text-[12.5px] italic leading-tight text-white/55', picture ? 'px-2 pb-1 pt-1' : 'pb-0.5')}><Forward size={12} aria-hidden />Forwarded</span>}
            {senderLabel}
            {quote}
            {voice ? (
              <>
                <VoiceBubble voiceId={message.voice_id as string} src={group ? `/api/group-voice/${message.voice_id}` : undefined} durationMs={message.duration_ms ?? 1000} peaks={message.peaks ?? null} mine={mine} />
                <div className="mt-1 flex justify-end">{meta}</div>
              </>
            ) : picture ? (
              <>
                <button type="button" onClick={() => onOpenImage(message)} aria-label="Open picture" className="relative block overflow-hidden rounded-[14px]">
                  <img src={`${group ? '/api/group-image' : '/api/message-image'}/${message.image_id}`} alt={message.content || 'Picture'} loading="lazy" className="block max-h-80 w-full min-w-[10rem] max-w-[17rem] bg-black/20 object-cover" />
                  {!message.content && <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/55 px-2 py-1">{meta}</span>}
                </button>
                {message.content && (
                  <p className="selectable whitespace-pre-wrap break-words px-2 pb-1 pt-1.5 text-[15.5px] leading-[1.35]">
                    {renderText(message.content)}{translated}
                    <span aria-hidden className="inline-block h-0" style={{ width: metaRoom }} />
                    <span className="absolute bottom-[7px] right-3">{meta}</span>
                  </p>
                )}
              </>
            ) : (
              <>
                {renderText(message.content)}{translated}
                {/* Reserves room at the end of the last line; the time sits in it, bottom right. */}
                <span aria-hidden className="inline-block h-0" style={{ width: metaRoom }} />
                <span className="absolute bottom-[5px] right-2.5">{meta}</span>
              </>
            )}
            {chips}
          </div>
        )}
        {!mine && actions}
      </div>
      {/* Touches in the dialog must not count as holding the message behind it. */}
      {askTranslate && <span className="contents" onPointerDown={event => event.stopPropagation()}><ConfirmDialog onClose={() => setAskTranslate(false)} confirm={{ title: 'Translate with Google?', description: 'To translate a message, Lune sends its text to Google. Nothing else about the chat is sent, and Lune doesn’t keep the translation. You’ll only be asked once.', action: 'Translate', run: async () => { allowChatTranslate(); await translate(); } }} /></span>}
      {menu && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={() => setMenu(false)} />
          <div role="menu" className={cn('absolute bottom-full z-50 mb-1 flex flex-col overflow-hidden rounded-2xl glass-strong text-sm text-white', mine ? 'right-3' : 'left-3')}>
            {canReact && (
              <div className="flex gap-0.5 px-2 py-1.5" role="group" aria-label="React">
                {REACTIONS.map(emoji => {
                  const picked = message.reactions?.some(reaction => reaction.user_id === myId && reaction.emoji === emoji);
                  return <button key={emoji} type="button" role="menuitem" aria-label={`React ${emoji}`} onClick={() => { setMenu(false); onReact(message, emoji); }} className={cn('flex h-9 w-9 items-center justify-center rounded-full text-[22px] transition-transform active:scale-90', picked ? 'bg-white/20' : 'hover:bg-white/10')}>{emoji}</button>;
                })}
              </div>
            )}
            <div className="grid grid-cols-3 border-t border-white/10 first:border-t-0">
              {canReply && <button role="menuitem" type="button" onClick={() => { setMenu(false); onReply(message); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 active:bg-white/10"><CornerUpLeft size={15} />Reply</button>}
              {copyable && <button role="menuitem" type="button" onClick={() => { setMenu(false); void copy(); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 active:bg-white/10"><Copy size={14} />Copy</button>}
              {canStar && <button role="menuitem" type="button" onClick={() => { setMenu(false); onStar(message); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 active:bg-white/10"><Star size={14} className={starred ? 'fill-amber-300 text-amber-300' : undefined} />{starred ? 'Unstar' : 'Star'}</button>}
              {canForward && <button role="menuitem" type="button" onClick={() => { setMenu(false); onForward(message); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 active:bg-white/10"><Forward size={14} />Forward</button>}
              {canTranslate && <button role="menuitem" type="button" onClick={() => { setMenu(false); if (translation) setTranslation(null); else if (chatTranslateAllowed()) void translate(); else setAskTranslate(true); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 active:bg-white/10"><Languages size={14} />{translation ? 'Original' : 'Translate'}</button>}
              {mayEdit && <button role="menuitem" type="button" onClick={() => { setMenu(false); onEdit(message); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 active:bg-white/10"><Pencil size={14} />Edit</button>}
              {canReport && <button role="menuitem" type="button" onClick={() => { setMenu(false); onReport?.(message); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-red-300 active:bg-white/10"><Flag size={14} />Report</button>}
              {mayDelete && <button role="menuitem" type="button" onClick={() => { setMenu(false); onDelete(message); }} className="flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-red-300 active:bg-white/10"><Trash2 size={14} />Delete</button>}
            </div>
          </div>
        </>
      )}
    </div>
  );
});
MessageRow.displayName = 'MessageRow';

/** Placeholder bubbles while a conversation loads for the first time. */
const ThreadSkeleton = () => (
  <div aria-hidden className="animate-pulse space-y-3 px-5 py-4">
    {[['w-44', false], ['w-64', true], ['w-36', false], ['w-56', true], ['w-28', false], ['w-48', true]].map(([width, mine], index) => (
      <div key={index} className={cn('flex', mine ? 'justify-end' : 'justify-start')}><div className={cn('h-10 rounded-[18px]', width as string, mine ? 'bg-lune-500/35' : 'bg-white/[0.09]')} /></div>
    ))}
  </div>
);

interface ComposerProps {
  peerId: string; myId: string; name: string; features: Features;
  replyTo: ThreadMessage | null; onCancelReply: () => void; onSent: (message: ThreadMessage) => void;
  /** A message of yours being edited: its text goes in the box and Send saves the change. */
  editing: ThreadMessage | null; onCancelEdit: () => void; onEdited: (message: ThreadMessage) => void;
  /** peerId is a group's ID: messages go to /api/groups instead of /api/messages. */
  group?: boolean;
}

/**
 * The message box. It owns what you are typing and the voice recorder, so each keystroke (and each
 * tick of a recording) re-renders only this box, never the whole conversation.
 */
const Composer = memo(({ peerId, myId, name, features, replyTo, onCancelReply, onSent, editing, onCancelEdit, onEdited, group }: ComposerProps) => {
  const recorder = useVoiceRecorder();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const sendingRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<File | null>(null);
  const pictureUrl = useMemo(() => (picture ? URL.createObjectURL(picture) : ''), [picture]);
  useEffect(() => () => { if (pictureUrl) URL.revokeObjectURL(pictureUrl); }, [pictureUrl]);
  const replyId = replyTo && features.replies ? replyTo.id : null;

  // Starting a reply puts the cursor in the box.
  useEffect(() => { if (replyTo) { setEmojiOpen(false); box.current?.focus(); } }, [replyTo]);
  // Editing puts the message's text in the box; finishing (or cancelling) empties it.
  useEffect(() => {
    setDraft(editing ? editing.content : '');
    if (editing) { setEmojiOpen(false); setPicture(null); requestAnimationFrame(() => { const el = box.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }); }
  }, [editing]);

  // "typing…" for the other member: sent at most every 4 seconds while you type, cleared when you stop.
  const typingAt = useRef(0);
  const signalTyping = useCallback((typing: boolean) => {
    if (!features.edits) return;
    if (typing && Date.now() - typingAt.current < 4000) return;
    if (!typing && !typingAt.current) return;
    typingAt.current = typing ? Date.now() : 0;
    void api(`/api/messages/${peerId}/typing`, { method: 'POST', body: { typing } }).catch(() => undefined);
  }, [features.edits, peerId]);
  useEffect(() => () => signalTyping(false), [signalTyping]);

  // The box grows with what you type, up to about five lines. Done in a frame callback so typing is never blocked.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
    });
    return () => cancelAnimationFrame(frame);
  }, [draft]);

  // The box stays on while a message is on its way: switching it off would close the phone's keyboard every time.
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const typed = draft, content = draft.trim();
    if ((!content && !picture) || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError('');
    setEmojiOpen(false);
    signalTyping(false);
    try {
      if (editing) {
        onEdited(await api<ThreadMessage>(`/api/message/${editing.id}`, { method: 'PATCH', body: { content } }));
        onCancelEdit();
        return;
      }
      if (picture) {
        // A picture goes with whatever is typed as its caption.
        onSent(await uploadChatImage<ThreadMessage>(peerId, await prepareImage(picture), content, replyId, group ? '/api/groups' : '/api/messages'));
        setPicture(null);
      } else {
        onSent(await api<ThreadMessage>(`${group ? '/api/groups' : '/api/messages'}/${peerId}`, { method: 'POST', body: { content, ...(replyId ? { reply_to: replyId } : {}) } }));
      }
      // Keeps what you started typing meanwhile.
      setDraft(now => (now.startsWith(typed) ? now.slice(typed.length).trimStart() : now === typed ? '' : now));
      onCancelReply();
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : 'Your message could not be sent. Please try again.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const sendVoice = async (recording: Recording | null) => {
    if (!recording) { setSendError('That was too short. Keep the mic going a little longer to record a voice message.'); return; }
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError('');
    try {
      onSent(await uploadVoice<ThreadMessage>(peerId, recording.blob, recording.durationMs, recording.peaks, replyId, group ? '/api/groups' : '/api/messages'));
      onCancelReply();
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : 'Your voice message could not be sent. Please try again.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const startRecording = () => {
    setSendError('');
    setEmojiOpen(false);
    // At the two-minute limit the recorder stops itself and sends what it has.
    void recorder.start(result => void sendVoice(result));
  };

  const addEmoji = (emoji: string) => {
    const el = box.current;
    const from = el?.selectionStart ?? draft.length;
    const to = el?.selectionEnd ?? draft.length;
    setDraft((draft.slice(0, from) + emoji + draft.slice(to)).slice(0, MAX_LENGTH));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + emoji.length, from + emoji.length); });
  };

  const pickPicture = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!PICTURE_TYPES.includes(file.type)) { setSendError('Choose a JPG, PNG, WebP or GIF picture.'); return; }
    setSendError('');
    setPicture(file);
    box.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') { if (editing) onCancelEdit(); else if (replyTo) onCancelReply(); else setEmojiOpen(false); return; }
    // Phone keyboards report Enter as a new line while composing; only a real Enter (not mid-word) sends.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) { event.preventDefault(); void send(); }
  };

  const problem = sendError || recorder.error;

  return (
    <form onSubmit={send} data-keep-keyboard className="kb-tight relative px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1.5">
      {problem && <p role="alert" className="mb-2 rounded-2xl border border-red-400/25 bg-red-500/20 px-3.5 py-2 text-sm text-red-100 backdrop-blur">{problem}</p>}
      {editing && (
        <div className="tg-pill mb-2 flex items-center gap-3 rounded-2xl py-2 pl-3 pr-2">
          <Pencil className="h-4 w-4 shrink-0 text-lune-300" aria-hidden />
          <div className="min-w-0 flex-1 border-l-[3px] border-lune-300 pl-2.5">
            <p className="truncate text-[13px] font-semibold text-lune-300">Editing message</p>
            <p className="truncate text-[13px] text-white/70">{editing.content}</p>
          </div>
          <button type="button" onClick={onCancelEdit} aria-label="Cancel editing" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"><X size={17} /></button>
        </div>
      )}
      {replyTo && !editing && features.replies && !recorder.recording && (
        <div className="tg-pill mb-2 flex items-center gap-3 rounded-2xl py-2 pl-3 pr-2">
          <CornerUpLeft className="h-4 w-4 shrink-0 text-lune-300" aria-hidden />
          <div className="min-w-0 flex-1 border-l-[3px] border-lune-300 pl-2.5">
            <p className="truncate text-[13px] font-semibold text-lune-300">Replying to {replyTo.sender_id === myId ? 'yourself' : group ? (replyTo.sender_name ?? name) : name}</p>
            <p className="truncate text-[13px] text-white/70">{replyTo.kind === 'voice' ? '🎤 Voice message' : replyTo.kind === 'image' ? `📷 ${replyTo.content || 'Photo'}` : replyTo.content}</p>
          </div>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"><X size={17} /></button>
        </div>
      )}
      {picture && !recorder.recording && (
        <div className="tg-pill mb-2 flex items-center gap-3 rounded-2xl p-2">
          <img src={pictureUrl} alt="Picture to send" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
          <p className="min-w-0 flex-1 text-[13px] text-white/70">Add a caption below, then send.</p>
          <button type="button" onClick={() => setPicture(null)} disabled={sending} aria-label="Remove picture" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"><X size={17} /></button>
        </div>
      )}
      {emojiOpen && !recorder.recording && (
        <div role="dialog" aria-label="Emoji" className="tg-pill absolute bottom-full left-3 right-3 z-30 mb-2 grid max-h-44 grid-cols-9 gap-0.5 overflow-y-auto rounded-3xl p-2 sm:right-auto sm:w-[22rem]">
          {EMOJIS.map(emoji => <button key={emoji} type="button" onClick={() => addEmoji(emoji)} className="flex h-9 items-center justify-center rounded-xl text-xl transition-colors hover:bg-white/10" aria-label={`Insert ${emoji}`}>{emoji}</button>)}
        </div>
      )}
      {recorder.recording ? (
        <div className="flex items-center gap-2">
          <CircleButton label="Cancel recording" onClick={recorder.cancel} className="text-red-300 hover:text-red-200"><Trash2 size={19} /></CircleButton>
          <div className="tg-pill flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full px-4">
            <span role="timer" aria-label="Recording time" className="flex shrink-0 items-center gap-2 text-[15px] font-medium tabular-nums"><span aria-hidden className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />{clock(recorder.elapsed)}</span>
            <div aria-hidden className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden">
              {recorder.live.map((bar, index) => <span key={index} style={{ height: `${Math.max(14, bar)}%` }} className="w-[3px] shrink-0 rounded-full bg-lune-300" />)}
            </div>
          </div>
          <CircleButton label="Send voice message" onClick={() => void recorder.stop().then(sendVoice)} disabled={sending} className="bg-lune-500 text-snow hover:bg-lune-600">
            {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal size={19} />}
          </CircleButton>
        </div>
      ) : (
        <div className="flex items-end gap-2">
          <CircleButton label="Emoji" onClick={() => setEmojiOpen(open => !open)} className={emojiOpen ? 'text-lune-300' : undefined}><Smile size={21} /></CircleButton>
          <div className="tg-pill flex min-h-[2.75rem] min-w-0 flex-1 items-center rounded-[1.4rem] px-4 transition-shadow focus-within:shadow-[0_0_0_2px_rgba(192,132,252,0.45)]">
            {/* 16px: smaller text makes iPhones zoom the whole page when the box is tapped. */}
            <textarea
              ref={box} value={draft} onChange={event => { setDraft(event.target.value); if (!editing) signalTyping(!!event.target.value.trim()); }} onKeyDown={onKeyDown}
              maxLength={MAX_LENGTH} rows={1} enterKeyHint="send" autoComplete="off" autoCorrect="on" autoCapitalize="sentences" spellCheck
              aria-label={editing ? 'Edit your message' : `Message ${name}`} placeholder={editing ? 'Edit your message' : replyTo ? 'Write your reply' : 'Message'}
              className="max-h-[132px] min-h-[2.25rem] w-full resize-none bg-transparent py-[9px] text-[16px] leading-snug text-white outline-none placeholder:text-white/45 disabled:opacity-60"
            />
            {features.images && !editing && (
              <>
                <input ref={fileInput} type="file" accept={PICTURE_TYPES.join(',')} onChange={pickPicture} className="hidden" aria-label="Choose a picture" />
                <button type="button" onClick={() => fileInput.current?.click()} disabled={sending} aria-label="Send a picture" title="Send a picture" className="-mr-2 ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/65 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"><ImagePlus size={20} /></button>
              </>
            )}
          </div>
          {draft.trim() || picture ? (
            <CircleButton type="submit" label={editing ? 'Save edit' : 'Send message'} disabled={sending} className="bg-lune-500 text-snow hover:bg-lune-600">
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : editing ? <Check size={19} /> : <SendHorizontal size={19} />}
            </CircleButton>
          ) : features.voice && !editing ? (
            <CircleButton label="Record a voice message" onClick={startRecording} disabled={sending}>
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic size={21} />}
            </CircleButton>
          ) : (
            <CircleButton type="submit" label="Send message" disabled className="bg-lune-500/60 text-white"><SendHorizontal size={19} /></CircleButton>
          )}
        </div>
      )}
      {draft.length > MAX_LENGTH - 200 && <p className="mt-1 text-right text-xs tabular-nums text-white/50">{draft.length}/{MAX_LENGTH}</p>}
    </form>
  );
});
Composer.displayName = 'Composer';

/** Right pane: one conversation. Polls for new messages while the tab is visible. */
const Thread = ({ peer, myId, unreadElsewhere, onActivity }: { peer: PublicProfile; myId: string; unreadElsewhere: number; onActivity: () => void }) => {
  const { call, busy: callBusy, startCall } = useCall();
  const cached = threadCache.get(cacheKey(myId, peer.id))?.data;
  const [member, setMember] = useState<ThreadMember | null>(cached?.member ?? null);
  const [messages, setMessages] = useState<ThreadMessage[]>(cached?.messages ?? []);
  const [features, setFeatures] = useState<Features>(cached?.features ?? { voice: true, replies: false });
  const [ready, setReady] = useState(!!cached);
  const [loadError, setLoadError] = useState('');
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [divider, setDivider] = useState<{ id: string; count: number } | null>(null);
  // Online / last seen / typing, your stars in this chat, and your pin / mute / archive settings for it.
  const [presence, setPresence] = useState<Presence | null>(cached?.presence ?? null);
  const [starredIds, setStarredIds] = useState<Set<string>>(() => new Set(cached?.starredIds ?? []));
  const [settings, setSettings] = useState<ChatSettings | null>(cached?.settings ?? null);
  const [editing, setEditing] = useState<ThreadMessage | null>(null);
  const [forwarding, setForwarding] = useState<ThreadMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<{ id: string; content: string; created_at: string; sender_id: string }[] | null>(null);
  const wantedJump = useRef(new URLSearchParams(window.location.search).get('m'));
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastSeen = useRef(cached ? signatureOf(cached.messages) : '');
  const knownCount = useRef(cached?.messages.length ?? 0);
  const dividerSet = useRef(false);
  const threadVersion = useRef<string | null>(null);
  const lastActivity = useRef(Date.now());

  const load = useCallback(async () => {
    try {
      // An unchanged conversation comes back as { unchanged: true }: nothing to download or redraw.
      const result = await api<(ThreadData & { v?: string }) | { unchanged: true; v: string }>(`/api/messages/${peer.id}${threadVersion.current ? `?v=${threadVersion.current}` : ''}`);
      if (result.v) threadVersion.current = result.v;
      if ('unchanged' in result) { setLoadError(''); return; }
      const data = result;
      lastActivity.current = Math.max(lastActivity.current, ...data.messages.slice(-1).map(message => new Date(message.created_at).getTime()));
      remember(myId, peer.id, data);
      setMember(data.member);
      setFeatures(data.features);
      setPresence(data.presence ?? null);
      // Someone typing counts as activity, so the chat keeps checking every 4 seconds, not 8.
      if (data.presence?.typing) lastActivity.current = Date.now();
      setStarredIds(new Set(data.starredIds ?? []));
      setSettings(data.settings ?? null);
      // Only replace the list when something changed, so polling never jolts the scroll position.
      const signature = signatureOf(data.messages);
      if (signature !== lastSeen.current) {
        lastSeen.current = signature;
        const arrived = data.messages.slice(knownCount.current).filter(message => message.sender_id !== myId).length;
        if (arrived > 0 && knownCount.current > 0 && !stick.current) setNewBelow(count => count + arrived);
        knownCount.current = data.messages.length;
        setMessages(data.messages);
      }
      if (data.unreadIds.length) {
        // The first time you open a conversation with unread messages, mark where they start.
        if (!dividerSet.current) {
          dividerSet.current = true;
          const first = data.messages.find(message => data.unreadIds.includes(message.id));
          if (first) setDivider({ id: first.id, count: data.unreadIds.length });
        }
        announceMessagesChanged();
        onActivity();
      }
      setLoadError('');
    } catch (cause) {
      setLoadError(cause instanceof ApiError && cause.status === 403 ? cause.message : 'This conversation could not be loaded. Check your connection.');
    } finally {
      setReady(true);
    }
  }, [peer.id, myId, onActivity]);

  // Check every 4 seconds while the conversation is active, every 8 once it has been quiet for 2 minutes.
  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === 'visible') await load();
      if (stopped) return;
      const quiet = Date.now() - lastActivity.current > 2 * 60 * 1000;
      timer = window.setTimeout(() => void tick(), quiet ? 8000 : 4000);
    };
    void tick();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [load]);

  // When the keyboard opens or closes the visible area changes size: stay on the newest message if you were there.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const keepBottom = () => {
      const box = scroller.current;
      if (box && stick.current) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
    };
    viewport.addEventListener('resize', keepBottom);
    return () => viewport.removeEventListener('resize', keepBottom);
  }, []);

  // Scroll to the newest message before the screen is painted, so the conversation never visibly jumps.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && stick.current) box.scrollTop = box.scrollHeight;
  }, [messages, ready]);

  const jumpToLatest = () => {
    const box = scroller.current;
    if (!box) return;
    stick.current = true;
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    setNewBelow(0);
  };

  const startReply = useCallback((message: ThreadMessage) => {
    setReplyTo(message);
  }, []);

  const cancelReply = useCallback(() => setReplyTo(null), []);

  const jumpTo = useCallback((id: string) => {
    const target = document.getElementById(`msg-${id}`);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashId(id);
    setTimeout(() => setFlashId(current => (current === id ? null : current)), 1600);
  }, []);

  const appendSent = (sent: ThreadMessage) => {
    stick.current = true;
    lastActivity.current = Date.now();
    setMessages(previous => {
      const next = previous.some(message => message.id === sent.id) ? previous : [...previous, sent];
      lastSeen.current = signatureOf(next);
      knownCount.current = next.length;
      return next;
    });
    announceMessagesChanged();
    onActivity();
  };

  // Reactions and deletes show at once and are then confirmed by the server (or put back if it refuses).
  const patchMessage = useCallback((id: string, change: (message: ThreadMessage) => ThreadMessage) => {
    setMessages(previous => {
      const next = previous.map(message => message.id === id ? change(message) : message);
      lastSeen.current = signatureOf(next);
      return next;
    });
  }, []);

  const react = useCallback(async (message: ThreadMessage, emoji: string) => {
    const mineBefore = message.reactions?.find(reaction => reaction.user_id === myId)?.emoji;
    const removing = mineBefore === emoji;
    patchMessage(message.id, current => ({
      ...current,
      reactions: [...(current.reactions ?? []).filter(reaction => reaction.user_id !== myId), ...(removing ? [] : [{ emoji, user_id: myId }])],
    }));
    try {
      const result = await api<{ reactions: { emoji: string; user_id: string }[] }>(`/api/message/${message.id}/react`, { method: 'POST', body: { emoji } });
      patchMessage(message.id, current => ({ ...current, reactions: result.reactions }));
    } catch (cause) {
      patchMessage(message.id, current => ({ ...current, reactions: message.reactions ?? [] }));
      showError(cause instanceof Error ? cause.message : 'Your reaction could not be saved. Please try again.');
    }
  }, [myId, patchMessage]);

  const askDelete = useCallback((message: ThreadMessage) => setConfirm({
    title: 'Delete this message?',
    description: 'It is deleted for everyone in this chat. This can’t be undone.',
    action: 'Delete',
    run: async () => {
      await api(`/api/message/${message.id}`, { method: 'DELETE' });
      patchMessage(message.id, current => ({ ...current, deleted: true, content: '', image_id: null, reactions: [] }));
      announceMessagesChanged();
      onActivity();
    },
  }), [patchMessage, onActivity]);

  const openImage = useCallback((message: ThreadMessage) => { if (message.image_id) setViewer(`/api/message-image/${message.image_id}`); }, []);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const reportMessage = useCallback((message: ThreadMessage) => setReporting({ type: 'message', id: message.id, label: `Message from @${peer.username}` }), [peer.username]);

  const toggleStar = useCallback(async (message: ThreadMessage) => {
    const next = !starredIds.has(message.id);
    const flip = (on: boolean) => setStarredIds(previous => { const copy = new Set(previous); if (on) copy.add(message.id); else copy.delete(message.id); return copy; });
    flip(next);
    try {
      await api(`/api/message/${message.id}/star`, { method: 'POST', body: { active: next } });
      threadVersion.current = null;
    } catch (cause) {
      flip(!next);
      showError(cause instanceof Error ? cause.message : 'That could not be saved.');
    }
  }, [starredIds]);
  const startForward = useCallback((message: ThreadMessage) => setForwarding(message), []);
  const startEdit = useCallback((message: ThreadMessage) => { setReplyTo(null); setEditing(message); }, []);
  const cancelEdit = useCallback(() => setEditing(null), []);
  const applyEdit = useCallback((updated: ThreadMessage) => patchMessage(updated.id, current => ({ ...current, ...updated })), [patchMessage]);

  // Pin, mute and archive are yours alone; the chat list picks them up straight away.
  const changeSettings = async (change: { pinned?: boolean; archived?: boolean; muted_hours?: number }, done: string) => {
    try {
      setSettings(await api<ChatSettings>(`/api/messages/${peer.id}/settings`, { method: 'POST', body: change }));
      threadVersion.current = null;
      announceMessagesChanged();
      onActivity();
      showSuccess(done);
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : 'That could not be saved.');
    }
  };

  // Search this chat (the whole history, on the server), a moment after you stop typing.
  useEffect(() => {
    const term = searchTerm.trim();
    if (!searchOpen || term.length < 2) { setSearchResults(null); return; }
    let active = true;
    const timer = setTimeout(() => {
      api<{ items: { id: string; content: string; created_at: string; sender_id: string }[] }>(`/api/messages/${peer.id}/search?q=${encodeURIComponent(term)}`)
        .then(data => { if (active) setSearchResults(data.items); })
        .catch(() => { if (active) setSearchResults([]); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [searchOpen, searchTerm, peer.id]);
  const openResult = (id: string) => {
    if (document.getElementById(`msg-${id}`)) { stick.current = false; jumpTo(id); }
    else showError('That message is further back than this chat has loaded.');
  };

  // Opened from Starred (?m=<id>): go to that message once it has loaded.
  useEffect(() => {
    const id = wantedJump.current;
    if (!id || !messages.some(message => message.id === id)) return;
    wantedJump.current = null;
    stick.current = false;
    requestAnimationFrame(() => jumpTo(id));
  }, [messages, jumpTo]);

  const blocked = !!member?.blocked;
  const shown = member ?? { username: peer.username, display_name: peer.display_name ?? '', avatar_url: peer.avatar_url };
  const name = displayNameOf(shown);
  const canCall = !blocked && !call && !callBusy;
  const callPeer = { id: peer.id, username: peer.username, display_name: shown.display_name, avatar_url: shown.avatar_url };
  const canReply = features.replies && !blocked;

  // Group the messages by day, so each day's date pill can stay at the top while that day scrolls.
  const days = useMemo(() => {
    const groups: { key: string; label: string; items: { message: ThreadMessage; index: number }[] }[] = [];
    messages.forEach((message, index) => {
      const key = format(new Date(message.created_at), 'yyyy-MM-dd');
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.items.push({ message, index });
      else groups.push({ key, label: dayLabel(message.created_at), items: [{ message, index }] });
    });
    return groups;
  }, [messages]);

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <Link to="/messages" aria-label="Back to conversations" className="tg-pill flex h-11 shrink-0 items-center gap-1 rounded-full pl-2.5 pr-3.5 text-white md:hidden">
          <ArrowLeft size={20} />
          {unreadElsewhere > 0 && <span className="rounded-full bg-lune-500 px-1.5 text-[12px] font-semibold leading-5">{unreadElsewhere > 999 ? '999+' : unreadElsewhere}</span>}
        </Link>
        <Link to={`/profile/${encodeURIComponent(peer.username)}`} className="tg-pill flex h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-full px-4 text-center transition-colors hover:bg-white/[0.08]">
          <span className="max-w-full truncate text-[15px] font-semibold leading-tight">{name} <VerifiedBadge username={peer.username} /></span>
          <span className={cn('max-w-full truncate text-[12px] leading-tight', presence?.typing || presence?.online ? 'text-lune-200' : 'text-white/55')}>
            {presence?.typing ? 'typing…' : presence?.online ? 'online' : presence?.last_seen_at ? lastSeenLabel(presence.last_seen_at) : `@${peer.username}`}
          </span>
        </Link>
        <div className="tg-pill flex h-11 shrink-0 items-center rounded-full px-1">
          <button type="button" disabled={!canCall} onClick={() => void startCall(callPeer, 'audio')} aria-label={`Voice call ${name}`} title="Voice call" className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"><Phone size={18} /></button>
          <button type="button" disabled={!canCall} onClick={() => void startCall(callPeer, 'video')} aria-label={`Video call ${name}`} title="Video call" className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"><Video size={19} /></button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Chat options" title="More" className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"><EllipsisVertical size={18} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => { setSearchOpen(true); setSearchTerm(''); }}><Search className="mr-2 h-4 w-4" />Search in chat</DropdownMenuItem>
              {settings && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void changeSettings({ pinned: !settings.pinned }, settings.pinned ? 'Chat unpinned' : 'Chat pinned to the top')}><Pin className="mr-2 h-4 w-4" />{settings.pinned ? 'Unpin chat' : 'Pin chat'}</DropdownMenuItem>
                  {settings.muted
                    ? <DropdownMenuItem onSelect={() => void changeSettings({ muted_hours: 0 }, 'Notifications back on for this chat')}><BellOff className="mr-2 h-4 w-4" />Unmute</DropdownMenuItem>
                    : ([[8, '8 hours'], [168, '1 week'], [-1, 'Always']] as const).map(([hours, label]) => (
                      <DropdownMenuItem key={hours} onSelect={() => void changeSettings({ muted_hours: hours }, `Muted${hours === -1 ? '' : ` for ${label}`}`)}><BellOff className="mr-2 h-4 w-4" />Mute: {label}</DropdownMenuItem>
                    ))}
                  <DropdownMenuItem onSelect={() => void changeSettings({ archived: !settings.archived }, settings.archived ? 'Chat moved back to your list' : 'Chat archived')}><Archive className="mr-2 h-4 w-4" />{settings.archived ? 'Unarchive chat' : 'Archive chat'}</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Link to={`/profile/${encodeURIComponent(peer.username)}`} aria-label={`${name}’s profile`} className="shrink-0 rounded-full ring-2 ring-white/15 transition-shadow hover:ring-lune-300/60"><Person member={shown} size="h-11 w-11" /></Link>
      </header>

      {searchOpen && (
        <div className="relative z-20 mx-3 mb-1">
          <div className="tg-pill flex items-center gap-2 rounded-full pl-3.5 pr-1">
            <Search size={16} className="shrink-0 text-white/50" aria-hidden />
            <input autoFocus value={searchTerm} onChange={event => setSearchTerm(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false); }}
              maxLength={100} placeholder="Search this chat" aria-label="Search this chat" className="h-10 min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/45" />
            <button type="button" onClick={() => setSearchOpen(false)} aria-label="Close search" className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10"><X size={16} /></button>
          </div>
          {searchResults && (
            <ul aria-label="Search results" className="tg-pill absolute left-0 right-0 top-full mt-1 max-h-64 overflow-y-auto rounded-2xl py-1">
              {!searchResults.length && <li className="px-4 py-3 text-sm text-white/55">No messages match.</li>}
              {searchResults.map(result => (
                <li key={result.id}>
                  <button type="button" onClick={() => openResult(result.id)} className="block w-full px-4 py-2 text-left hover:bg-white/10">
                    <span className="block text-[12px] text-white/50">{result.sender_id === myId ? 'You' : name} · {format(new Date(result.created_at), 'd MMM yyyy, p')}</span>
                    <span className="line-clamp-2 text-[14px] text-white/85">{result.content}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div ref={scroller}
          onScroll={event => {
            const box = event.currentTarget;
            const near = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
            stick.current = near;
            setAtBottom(near);
            if (near) setNewBelow(0);
          }}
          className="tg-fade h-full overflow-y-auto overscroll-contain px-3 py-3 sm:px-5" aria-live="polite" aria-label={`Conversation with ${name}`}>
          {!ready && <ThreadSkeleton />}
          {ready && loadError && !messages.length && <p role="alert" className="py-10 text-center text-sm text-red-200">{loadError}</p>}
          {ready && !loadError && !messages.length && (
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <Person member={shown} size="h-20 w-20" />
              <p className="tg-pill rounded-full px-4 py-1.5 text-sm text-white/75">No messages yet. Say hi to {name} 👋</p>
            </div>
          )}
          {days.map(day => (
            <section key={day.key} aria-label={day.label}>
              <div className="sticky top-1 z-10 flex justify-center py-1.5"><span className="tg-pill rounded-full px-3 py-1 text-[12px] font-medium text-white/85">{day.label}</span></div>
              {day.items.map(({ message, index }) => (
                <Fragment key={message.id}>
                  {divider?.id === message.id && (
                    <div role="separator" className="my-3 flex items-center gap-3 px-2 text-[12px] font-semibold text-lune-200">
                      <span className="h-px flex-1 bg-lune-300/35" />{divider.count} unread message{divider.count === 1 ? '' : 's'}<span className="h-px flex-1 bg-lune-300/35" />
                    </div>
                  )}
                  <MessageRow message={message} mine={message.sender_id === myId}
                    startsRun={!sameRun(messages[index - 1], message)} endsRun={!sameRun(message, messages[index + 1])}
                    canReply={canReply} canReact={!!features.reactions && !blocked} canDelete={!!features.deletes} myId={myId} peerName={name} flash={flashId === message.id}
                    onReply={startReply} onJump={jumpTo} onReact={react} onDelete={askDelete} onOpenImage={openImage}
                    starred={starredIds.has(message.id)} canExtras={!!features.edits && !blocked} onStar={toggleStar} onForward={startForward} onEdit={startEdit} onReport={reportMessage} />
                </Fragment>
              ))}
            </section>
          ))}
          {presence?.typing && (
            <div className="mt-2.5 flex px-2.5" role="status" aria-label={`${name} is typing`}>
              <span className="tg-bubble tg-in flex items-center gap-1 rounded-[18px] rounded-bl-[4px] px-3.5 py-3">
                {[0, 1, 2].map(dot => <span key={dot} className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/60" style={{ animationDelay: `${dot * 0.15}s` }} />)}
              </span>
            </div>
          )}
        </div>

        {!atBottom && (
          <button type="button" onClick={jumpToLatest} aria-label={newBelow ? `Jump to latest, ${newBelow} new` : 'Jump to latest message'}
            className="tg-pill absolute bottom-3 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full text-white transition-transform hover:scale-105">
            <ChevronDown size={22} />
            {newBelow > 0 && <span className="absolute -top-1.5 -right-1 min-w-[1.25rem] rounded-full bg-lune-500 px-1 text-center text-[11px] font-semibold leading-5">{newBelow}</span>}
          </button>
        )}
      </div>

      {blocked ? (
        <p role="status" className="tg-pill mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] mt-1 rounded-full px-4 py-3 text-center text-sm text-white/65">You can’t message this account.</p>
      ) : (
        <Composer peerId={peer.id} myId={myId} name={name} features={features} replyTo={replyTo} onCancelReply={cancelReply} onSent={appendSent} editing={editing} onCancelEdit={cancelEdit} onEdited={applyEdit} />
      )}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
      {viewer && <Lightbox images={[viewer]} start={0} onClose={() => setViewer(null)} />}
      {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}
      {forwarding && (
        <ShareToChat title="Forward to…" onClose={() => setForwarding(null)}
          link={async ids => { const result = await api<{ sent: number }>(`/api/message/${forwarding.id}/forward`, { method: 'POST', body: { to: ids } }); announceMessagesChanged(); onActivity(); return result.sent; }} />
      )}
    </div>
  );
};

interface GroupData {
  group: { id: string; name: string; my_role: 'admin' | 'member' };
  members: GroupMember[]; messages: ThreadMessage[]; unreadIds: string[];
  /** True once the server can store reactions in groups. */
  reactions?: boolean;
  /** True once the server can store voice notes in groups. */
  voice?: boolean;
}
// A group has text, pictures, replies, reactions (once the server offers them) and deleting your own messages;
// voice notes (once the server offers them); the rest of the one-to-one extras are not part of groups yet.
const GROUP_FEATURES: Features = { voice: false, replies: true, images: true, deletes: true, reactions: false, edits: false };
const nothing = () => undefined;
const groupRun = (a?: ThreadMessage, b?: ThreadMessage) => !!a && !!b && a.kind !== 'system' && b.kind !== 'system' && sameRun(a, b);

/** A group chat: the messages (with who sent each), a box to write in, and the group's details. Polls while visible. */
const GroupThread = ({ groupId, myId, unreadElsewhere, onActivity }: { groupId: string; myId: string; unreadElsewhere: number; onActivity: () => void }) => {
  const navigate = useNavigate();
  const [data, setData] = useState<GroupData | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [divider, setDivider] = useState<{ id: string; count: number } | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastSeen = useRef('');
  const knownCount = useRef(0);
  const dividerSet = useRef(false);
  const version = useRef<string | null>(null);
  const lastActivity = useRef(Date.now());

  const messages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const groupFeatures = useMemo<Features>(() => ({ ...GROUP_FEATURES, voice: !!data?.voice }), [data?.voice]);
  // Names for quotes: everyone in the group now, plus people who have since left.
  const group = useMemo(() => {
    const names: Record<string, string> = {};
    for (const message of messages) if (message.sender_name) names[message.sender_id] = message.sender_name;
    for (const member of data?.members ?? []) names[member.id] = displayNameOf(member);
    return { names };
  }, [data?.members, messages]);

  const load = useCallback(async () => {
    try {
      // An unchanged group comes back as { unchanged: true }: nothing to download or redraw.
      const result = await api<(GroupData & { v?: string }) | { unchanged: true; v: string }>(`/api/groups/${groupId}${version.current ? `?v=${version.current}` : ''}`);
      if (result.v) version.current = result.v;
      if ('unchanged' in result) { setLoadError(''); return; }
      lastActivity.current = Math.max(lastActivity.current, ...result.messages.slice(-1).map(message => new Date(message.created_at).getTime()));
      const signature = signatureOf(result.messages);
      const same = signature === lastSeen.current;
      if (!same) {
        lastSeen.current = signature;
        const arrived = result.messages.slice(knownCount.current).filter(message => message.sender_id !== myId && message.kind !== 'system').length;
        if (arrived > 0 && knownCount.current > 0 && !stick.current) setNewBelow(count => count + arrived);
        knownCount.current = result.messages.length;
      }
      // Keep the same message list when only the members or the name changed, so the scroll position never jolts.
      setData(previous => (same && previous ? { ...result, messages: previous.messages } : result));
      if (result.unreadIds.length) {
        if (!dividerSet.current) {
          dividerSet.current = true;
          const first = result.messages.find(message => result.unreadIds.includes(message.id));
          if (first) setDivider({ id: first.id, count: result.unreadIds.length });
        }
        announceMessagesChanged();
        onActivity();
      }
      setLoadError('');
    } catch (cause) {
      setLoadError(cause instanceof ApiError && (cause.status === 404 || cause.status === 403) ? 'You’re not in this group.' : 'This group could not be loaded. Check your connection.');
    } finally {
      setReady(true);
    }
  }, [groupId, myId, onActivity]);

  // Check every 4 seconds while the group is active, every 8 once it has been quiet for 2 minutes.
  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === 'visible') await load();
      if (stopped) return;
      const quiet = Date.now() - lastActivity.current > 2 * 60 * 1000;
      timer = window.setTimeout(() => void tick(), quiet ? 8000 : 4000);
    };
    void tick();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [load]);

  // When the keyboard opens or closes the visible area changes size: stay on the newest message if you were there.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const keepBottom = () => {
      const box = scroller.current;
      if (box && stick.current) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
    };
    viewport.addEventListener('resize', keepBottom);
    return () => viewport.removeEventListener('resize', keepBottom);
  }, []);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && stick.current) box.scrollTop = box.scrollHeight;
  }, [messages, ready]);

  const jumpToLatest = () => {
    const box = scroller.current;
    if (!box) return;
    stick.current = true;
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    setNewBelow(0);
  };
  const startReply = useCallback((message: ThreadMessage) => setReplyTo(message), []);
  const cancelReply = useCallback(() => setReplyTo(null), []);
  const jumpTo = useCallback((id: string) => {
    const target = document.getElementById(`msg-${id}`);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashId(id);
    setTimeout(() => setFlashId(current => (current === id ? null : current)), 1600);
  }, []);

  const appendSent = (sent: ThreadMessage) => {
    stick.current = true;
    lastActivity.current = Date.now();
    setData(previous => {
      if (!previous) return previous;
      const next = previous.messages.some(message => message.id === sent.id) ? previous.messages : [...previous.messages, sent];
      lastSeen.current = signatureOf(next);
      knownCount.current = next.length;
      return { ...previous, messages: next };
    });
    announceMessagesChanged();
    onActivity();
  };

  const patchMessage = useCallback((id: string, change: (message: ThreadMessage) => ThreadMessage) => {
    setData(previous => {
      if (!previous) return previous;
      const next = previous.messages.map(message => (message.id === id ? change(message) : message));
      lastSeen.current = signatureOf(next);
      return { ...previous, messages: next };
    });
  }, []);

  const react = useCallback(async (message: ThreadMessage, emoji: string) => {
    const mineBefore = message.reactions?.find(reaction => reaction.user_id === myId)?.emoji;
    const removing = mineBefore === emoji;
    patchMessage(message.id, current => ({
      ...current,
      reactions: [...(current.reactions ?? []).filter(reaction => reaction.user_id !== myId), ...(removing ? [] : [{ emoji, user_id: myId }])],
    }));
    try {
      const result = await api<{ reactions: { emoji: string; user_id: string }[] }>(`/api/group-message/${message.id}/react`, { method: 'POST', body: { emoji } });
      patchMessage(message.id, current => ({ ...current, reactions: result.reactions }));
    } catch (cause) {
      patchMessage(message.id, current => ({ ...current, reactions: message.reactions ?? [] }));
      showError(cause instanceof Error ? cause.message : 'Your reaction could not be saved. Please try again.');
    }
  }, [myId, patchMessage]);

  const askDelete = useCallback((message: ThreadMessage) => setConfirm({
    title: 'Delete this message?',
    description: 'It is deleted for everyone in this group. This can’t be undone.',
    action: 'Delete',
    run: async () => {
      await api(`/api/group-message/${message.id}`, { method: 'DELETE' });
      patchMessage(message.id, current => ({ ...current, deleted: true, content: '', image_id: null }));
      announceMessagesChanged();
      onActivity();
    },
  }), [patchMessage, onActivity]);

  const openImage = useCallback((message: ThreadMessage) => { if (message.image_id) setViewer(`/api/group-image/${message.image_id}`); }, []);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const reportMessage = useCallback((message: ThreadMessage) => setReporting({ type: 'group_message', id: message.id, label: `Message from ${message.sender_name ?? 'a member'}` }), []);

  const name = data?.group.name ?? 'Group';
  const days = useMemo(() => {
    const out: { key: string; label: string; items: { message: ThreadMessage; index: number }[] }[] = [];
    messages.forEach((message, index) => {
      const key = format(new Date(message.created_at), 'yyyy-MM-dd');
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push({ message, index });
      else out.push({ key, label: dayLabel(message.created_at), items: [{ message, index }] });
    });
    return out;
  }, [messages]);

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <Link to="/messages" aria-label="Back to conversations" className="tg-pill flex h-11 shrink-0 items-center gap-1 rounded-full pl-2.5 pr-3.5 text-white md:hidden">
          <ArrowLeft size={20} />
          {unreadElsewhere > 0 && <span className="rounded-full bg-lune-500 px-1.5 text-[12px] font-semibold leading-5">{unreadElsewhere > 999 ? '999+' : unreadElsewhere}</span>}
        </Link>
        <button type="button" onClick={() => data && setInfoOpen(true)} aria-label="Group details" className="tg-pill flex h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-full px-4 text-center transition-colors hover:bg-white/[0.08]">
          <span className="max-w-full truncate text-[15px] font-semibold leading-tight">{name}</span>
          <span className="max-w-full truncate text-[12px] leading-tight text-white/55">{data ? `${data.members.length} ${data.members.length === 1 ? 'person' : 'people'} · tap for details` : ' '}</span>
        </button>
        <button type="button" onClick={() => data && setInfoOpen(true)} aria-label="Group details" title="Group details" className="shrink-0 rounded-full ring-2 ring-white/15 transition-shadow hover:ring-lune-300/60"><GroupAvatar size="h-11 w-11" /></button>
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={scroller}
          onScroll={event => {
            const box = event.currentTarget;
            const near = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
            stick.current = near;
            setAtBottom(near);
            if (near) setNewBelow(0);
          }}
          className="tg-fade h-full overflow-y-auto overscroll-contain px-3 py-3 sm:px-5" aria-live="polite" aria-label={`Group ${name}`}>
          {!ready && <ThreadSkeleton />}
          {ready && loadError && !data && (
            <div className="flex flex-col items-center gap-4 py-14 text-center">
              <p role="alert" className="tg-pill rounded-2xl px-5 py-3 text-sm text-red-200">{loadError}</p>
              <Button asChild variant="outline" className="rounded-full"><Link to="/messages">Back to messages</Link></Button>
            </div>
          )}
          {days.map(day => (
            <section key={day.key} aria-label={day.label}>
              <div className="sticky top-1 z-10 flex justify-center py-1.5"><span className="tg-pill rounded-full px-3 py-1 text-[12px] font-medium text-white/85">{day.label}</span></div>
              {day.items.map(({ message, index }) => (
                <Fragment key={message.id}>
                  {divider?.id === message.id && (
                    <div role="separator" className="my-3 flex items-center gap-3 px-2 text-[12px] font-semibold text-lune-200">
                      <span className="h-px flex-1 bg-lune-300/35" />{divider.count} unread message{divider.count === 1 ? '' : 's'}<span className="h-px flex-1 bg-lune-300/35" />
                    </div>
                  )}
                  {message.kind === 'system' ? (
                    <div className="my-2.5 flex justify-center px-2"><span className="tg-pill max-w-[88%] rounded-full px-3.5 py-1 text-center text-[12.5px] leading-snug text-white/70">{message.content}</span></div>
                  ) : (
                    <MessageRow message={message} mine={message.sender_id === myId}
                      startsRun={!groupRun(messages[index - 1], message)} endsRun={!groupRun(message, messages[index + 1])}
                      canReply canReact={!!data?.reactions} canDelete myId={myId} peerName={name} flash={flashId === message.id}
                      onReply={startReply} onJump={jumpTo} onReact={react} onDelete={askDelete} onOpenImage={openImage}
                      starred={false} canExtras={false} onStar={nothing} onForward={nothing} onEdit={nothing} group={group} onReport={reportMessage} />
                  )}
                </Fragment>
              ))}
            </section>
          ))}
        </div>

        {!atBottom && (
          <button type="button" onClick={jumpToLatest} aria-label={newBelow ? `Jump to latest, ${newBelow} new` : 'Jump to latest message'}
            className="tg-pill absolute bottom-3 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full text-white transition-transform hover:scale-105">
            <ChevronDown size={22} />
            {newBelow > 0 && <span className="absolute -top-1.5 -right-1 min-w-[1.25rem] rounded-full bg-lune-500 px-1 text-center text-[11px] font-semibold leading-5">{newBelow}</span>}
          </button>
        )}
      </div>

      {data && (
        <Composer peerId={groupId} group myId={myId} name={name} features={groupFeatures} replyTo={replyTo} onCancelReply={cancelReply} onSent={appendSent} editing={null} onCancelEdit={nothing} onEdited={nothing} />
      )}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
      {viewer && <Lightbox images={[viewer]} start={0} onClose={() => setViewer(null)} />}
      {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}
      {data && (
        <GroupInfoDialog open={infoOpen} onClose={() => setInfoOpen(false)} group={data.group} members={data.members} myId={myId}
          onChanged={() => { version.current = null; void load(); onActivity(); }}
          onLeft={() => { announceMessagesChanged(); onActivity(); navigate('/messages'); }} />
      )}
    </div>
  );
};

/** A chat on a phone takes the whole visible screen (above the keyboard), over the bottom bar. */
const MobileChatShell = ({ children }: { children: ReactNode }) => {
  const box = useVisualViewport();
  // The page behind must not scroll while the chat is open, or iPhones slide it when the keyboard opens.
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = before; };
  }, []);
  return createPortal(
    <div className="fixed inset-x-0 z-[60] flex flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)]" style={{ top: box.top, height: box.height }}>
      <ChatWallpaper />{children}
    </div>,
    document.body,
  );
};

const toProfile = (conversation: Conversation): PublicProfile => ({
  id: conversation.user_id, username: conversation.username, display_name: conversation.display_name,
  avatar_url: conversation.avatar_url, wallet_address: null, bio: '',
});

const MessagesView = ({ username, groupId, myId }: { username?: string; groupId?: string; myId: string }) => {
  const { getProfileByUsername } = useSocial();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [groupsAvailable, setGroupsAvailable] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [fetched, setFetched] = useState<PublicProfile | null>(null);
  const [fetchState, setFetchState] = useState<'idle' | 'loading' | 'missing' | 'error'>('idle');

  const loadList = useCallback(async () => {
    try {
      // Groups are a separate list: if it can't be loaded the one-to-one chats still show.
      const [data, groupData] = await Promise.all([
        api<{ items: Conversation[] }>('/api/messages'),
        api<{ items: GroupSummary[]; available?: boolean }>('/api/groups').catch(() => null),
      ]);
      setConversations(data.items);
      if (groupData) { setGroups(groupData.items); setGroupsAvailable(groupData.available !== false); }
      setListError('');
    } catch {
      setListError('Your conversations could not be loaded. Check your connection.');
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
    const timer = setInterval(() => { if (pollAllowed()) void loadList(); }, 30000);
    return () => clearInterval(timer);
  }, [loadList]);

  // Someone you already talk to is known from the list, so their chat opens at once. Anyone else
  // (a new conversation from a profile or a search) is looked up by username.
  const known = username ? conversations.find(conversation => conversation.username.toLowerCase() === username.toLowerCase()) : undefined;
  const knownPeer = useMemo(() => (known ? toProfile(known) : null), [known?.user_id, known?.username, known?.display_name, known?.avatar_url]); // eslint-disable-line react-hooks/exhaustive-deps
  const lookedUp = fetched && username && fetched.username.toLowerCase() === username.toLowerCase() ? fetched : null;
  const peer = knownPeer ?? lookedUp;

  useEffect(() => {
    if (!username || knownPeer) { setFetchState('idle'); return; }
    if (lookedUp) return;
    let active = true;
    setFetchState('loading');
    getProfileByUsername(username)
      .then(profile => { if (!active) return; setFetched(profile); setFetchState(profile ? 'idle' : 'missing'); })
      .catch(() => { if (active) setFetchState('error'); });
    return () => { active = false; };
  }, [username, knownPeer, lookedUp, getProfileByUsername]);

  const showThread = !!username || !!groupId;
  const isMobile = useIsMobile();
  const unreadElsewhere = conversations.reduce((total, conversation) => total + (conversation.user_id === peer?.id ? 0 : conversation.unread), 0)
    + groups.reduce((total, group) => total + (group.id === groupId ? 0 : group.unread), 0);
  const threadContent = (
    <>
      {groupId ? (
        <GroupThread key={groupId} groupId={groupId} myId={myId} unreadElsewhere={unreadElsewhere} onActivity={loadList} />
      ) : !showThread ? (
        <div className="flex flex-1 items-center justify-center p-6"><div className="tg-pill rounded-3xl px-8 py-10"><EmptyState icon={MessageCircle} title="Your messages">Pick a conversation, or search for someone to start a new one.</EmptyState></div></div>
      ) : peer ? (
        peer.id === myId
          ? <div className="flex flex-1 items-center justify-center p-6"><div className="tg-pill rounded-3xl px-8 py-10"><EmptyState icon={MessageCircle} title="That’s you">You can’t message yourself. Pick someone else from the list.</EmptyState></div></div>
          : <Thread key={peer.id} peer={peer} myId={myId} unreadElsewhere={unreadElsewhere} onActivity={loadList} />
      ) : fetchState === 'missing' || fetchState === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
          <div className="tg-pill rounded-3xl px-8 py-8"><EmptyState icon={MessageCircle} title={fetchState === 'missing' ? 'Member not found' : 'Couldn’t load this member'}>{fetchState === 'missing' ? `No account uses @${username}.` : 'Check your connection and try again.'}</EmptyState></div>
          <Button asChild variant="outline" className="rounded-full"><Link to="/messages">Back to messages</Link></Button>
        </div>
      ) : (
        <div role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-white/55"><Loader2 className="h-4 w-4 animate-spin" /> Opening…</div>
      )}
    </>
  );

  return (
    <div className="chat-shell relative isolate mx-auto grid h-[calc(100dvh-10rem)] min-h-[30rem] max-w-6xl grid-cols-[minmax(0,1fr)] overflow-hidden rounded-3xl border border-white/15 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.85)] md:grid-cols-[22rem_minmax(0,1fr)]">
      <ChatWallpaper />
      <aside className={cn('chat-aside relative z-10 flex min-h-0 min-w-0 flex-col border-white/10 bg-[rgba(12,8,24,0.55)] backdrop-blur-2xl md:border-r', showThread && 'hidden md:flex')}>
        <ConversationList conversations={conversations} groups={groups} groupsAvailable={groupsAvailable} loading={listLoading} error={listError} activeUsername={username} activeGroupId={groupId} myId={myId} onRetry={() => void loadList()} />
      </aside>
      {showThread && isMobile
        // On phones an open chat takes the whole visible screen, above the bottom bar and the keyboard.
        ? <MobileChatShell>{threadContent}</MobileChatShell>
        : <section className={cn('relative z-10 flex min-h-0 min-w-0 flex-col', !showThread && 'hidden md:flex')}>{threadContent}</section>}
    </div>
  );
};

const Messages = () => {
  const { username, groupId } = useParams();
  const { user, loading } = useWallet();

  return (
    <Layout>
      {loading ? (
        <div role="status" className="flex items-center justify-center gap-3 py-20 text-white/50"><Loader2 className="h-5 w-5 animate-spin" /> Loading…</div>
      ) : !user ? (
        <div className="lune-card mx-auto mt-10 max-w-lg">
          <EmptyState icon={MessageCircle} title="Log in to send messages">Messages are private between you and the person you’re talking to.</EmptyState>
          <div className="flex justify-center gap-3 pb-8"><Button asChild className="lune-btn"><Link to="/signin">Log in</Link></Button><Button asChild variant="outline"><Link to="/signup">Create account</Link></Button></div>
        </div>
      ) : (
        <MessagesView key={user.id} username={username} groupId={groupId} myId={user.id} />
      )}
    </Layout>
  );
};

export default Messages;
