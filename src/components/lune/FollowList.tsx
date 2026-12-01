import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, UserMinus, UserPlus, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { useSocial } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { displayNameOf } from '@/lib/names';
import { cn } from '@/lib/utils';
import { showError } from '@/utils/toast';

export type FollowKind = 'followers' | 'following';
interface Person { id: string; username: string; display_name: string | null; bio: string | null; avatar_url: string | null }
interface Page { items: Person[]; hasMore: boolean }

const TABS: { kind: FollowKind; label: string }[] = [
  { kind: 'followers', label: 'Followers' },
  { kind: 'following', label: 'Following' },
];

/** One row: who they are, and a Follow / Unfollow button for you. */
const Row = ({ person, onNavigate }: { person: Person; onNavigate: () => void }) => {
  const { user } = useWallet();
  const { isFollowing, followUser, unfollowUser, followingLoading, followingError } = useSocial();
  const [pending, setPending] = useState(false);
  const following = isFollowing(person.id);
  const isMe = user?.id === person.id;

  const toggle = async () => {
    if (pending) return;
    setPending(true);
    try {
      if (following) await unfollowUser(person.id); else await followUser(person.id);
    } catch (error) {
      showError(error instanceof Error ? error.message : 'That could not be saved. Try again.');
    } finally { setPending(false); }
  };

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Link to={`/profile/${encodeURIComponent(person.username)}`} onClick={onNavigate} className="shrink-0">
        <Avatar className="h-11 w-11">
          <AvatarImage src={person.avatar_url ?? undefined} className="object-cover" />
          <AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 text-snow font-semibold">{displayNameOf(person)[0]?.toUpperCase() || 'U'}</AvatarFallback>
        </Avatar>
      </Link>
      <Link to={`/profile/${encodeURIComponent(person.username)}`} onClick={onNavigate} className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate text-sm font-semibold text-white">{displayNameOf(person)}<VerifiedBadge username={person.username} /></p>
        <p className="truncate text-xs text-white/45">@{person.username}</p>
        {person.bio && <p className="mt-0.5 line-clamp-1 text-xs text-white/55">{person.bio}</p>}
      </Link>
      {user && !isMe && (
        <button type="button" onClick={() => void toggle()} disabled={pending || followingLoading || !!followingError} aria-pressed={following}
          aria-label={following ? `Unfollow @${person.username}` : `Follow @${person.username}`}
          className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors disabled:opacity-50',
            following ? 'border border-white/15 text-white/80 hover:border-red-400/40 hover:text-red-300' : 'lune-btn')}>
          {pending ? <Loader2 size={13} className="animate-spin" /> : following ? <UserMinus size={13} /> : <UserPlus size={13} />}
          {following ? 'Unfollow' : 'Follow'}
        </button>
      )}
    </li>
  );
};

/**
 * The people who follow a member, or whom they follow, in a pop-up with two tabs. Each person has a
 * Follow / Unfollow button, so you can tidy your own "Following" list right here.
 */
const FollowList = ({ username, open, kind, onKindChange, onClose, onChanged }: {
  username: string; open: boolean; kind: FollowKind; onKindChange: (kind: FollowKind) => void; onClose: () => void; onChanged?: () => void;
}) => {
  const [pages, setPages] = useState<Record<FollowKind, { people: Person[]; hasMore: boolean; loaded: boolean }>>({
    followers: { people: [], hasMore: false, loaded: false }, following: { people: [], hasMore: false, loaded: false },
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const { followingCount } = useSocial();
  const first = useRef(true);

  const load = useCallback(async (which: FollowKind, offset: number) => {
    const id = ++requestId.current;
    setBusy(true);
    setError('');
    try {
      const page = await api<Page>(`/api/profiles/${encodeURIComponent(username)}/follows?kind=${which}&offset=${offset}`);
      if (id !== requestId.current) return;
      setPages(previous => ({ ...previous, [which]: { people: offset ? [...previous[which].people, ...page.items] : page.items, hasMore: page.hasMore, loaded: true } }));
    } catch {
      if (id === requestId.current) setError('This list could not be loaded. Check your connection and try again.');
    } finally { if (id === requestId.current) setBusy(false); }
  }, [username]);

  // A different person's list, or a fresh open: start again.
  useEffect(() => {
    setPages({ followers: { people: [], hasMore: false, loaded: false }, following: { people: [], hasMore: false, loaded: false } });
  }, [username]);
  useEffect(() => {
    if (open && !pages[kind].loaded) void load(kind, 0);
  }, [open, kind, username, pages, load]);

  // Following or unfollowing from this list changes the counts on the profile behind it.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (open) onChanged?.();
  }, [followingCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = pages[kind];
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-md flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="px-4 pb-0 pt-5 text-left">
          <DialogTitle className="font-display">@{username}</DialogTitle>
          <DialogDescription className="sr-only">People who follow @{username}, and people they follow.</DialogDescription>
        </DialogHeader>
        <div role="tablist" aria-label="Followers and following" className="mt-3 flex border-b border-white/[0.08]">
          {TABS.map(tab => (
            <button key={tab.kind} type="button" role="tab" aria-selected={kind === tab.kind} onClick={() => onKindChange(tab.kind)}
              className={cn('relative flex-1 py-3 text-sm font-semibold transition-colors', kind === tab.kind ? 'text-white' : 'text-white/45 hover:text-white')}>
              {tab.label}
              {kind === tab.kind && <span className="absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-lune-400" />}
            </button>
          ))}
        </div>
        <div className="min-h-[12rem] flex-1 overflow-y-auto">
          {error && <p role="alert" className="m-4 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error} <button type="button" onClick={() => void load(kind, current.people.length)} className="underline">Retry</button></p>}
          {!current.loaded && !error && <p role="status" className="flex items-center justify-center gap-2 py-14 text-sm text-white/50"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
          {current.loaded && current.people.length === 0 && (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <Users className="text-white/30" size={28} />
              <p className="text-sm font-semibold text-white/80">{kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'}</p>
              <p className="text-xs text-white/45">{kind === 'followers' ? 'When people follow this account, they show up here.' : 'Accounts this member follows show up here.'}</p>
            </div>
          )}
          {current.people.length > 0 && (
            <ul className="divide-y divide-white/[0.05]">
              {current.people.map(person => <Row key={person.id} person={person} onNavigate={onClose} />)}
            </ul>
          )}
          {current.hasMore && (
            <div className="p-3">
              <button type="button" disabled={busy} onClick={() => void load(kind, current.people.length)} className="w-full rounded-xl border border-white/[0.08] py-2.5 text-sm font-semibold text-lune-300 hover:bg-white/[0.04] disabled:opacity-50">
                {busy ? 'Loading…' : 'Show more'}
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FollowList;
