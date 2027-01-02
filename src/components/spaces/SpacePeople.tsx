import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, Flag, Hand, Loader2, Mic, MicOff, Search, ShieldCheck, ShieldOff, UserPlus, UserRound, UserX } from 'lucide-react';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useSocial } from '@/context/SocialContext';
import type { SpaceRoom } from '@/context/SpaceContext';
import type { SpaceMember } from '@/lib/spaces/useSpaceRoom';
import { cn } from '@/lib/utils';
import { showError } from '@/utils/toast';
import SpaceAvatar from './SpaceAvatar';

export const roleOf = (m: SpaceMember) => (m.role === 'host' ? 'Host' : m.cohost ? 'Co-host' : m.role === 'speaker' ? 'Speaker' : 'Listener');
export const nameOf = (m: SpaceMember) => m.display || m.name;
export const byHand = (a: SpaceMember, b: SpaceMember) => (a.handAt ?? 0) - (b.handAt ?? 0);

interface Action { icon: typeof Mic; label: string; run: () => void; danger?: boolean }

/** One person: who they are, follow them, and what a host can do. */
export const PersonSheet = ({ person, me, room, canModerate, onReport, onRemove, onClose }: {
  person: SpaceMember; me: string; room: SpaceRoom; canModerate: boolean; onReport: () => void; onRemove: () => void; onClose: () => void;
}) => {
  const { followUser, unfollowUser, isFollowing } = useSocial();
  const [busy, setBusy] = useState(false);
  const mine = person.id === me;
  const following = isFollowing(person.id);
  const isHost = room.role === 'host';
  const manage = canModerate && !mine && person.role !== 'host' && (isHost || !person.cohost);

  const follow = async () => {
    setBusy(true);
    try { await (following ? unfollowUser(person.id) : followUser(person.id)); } catch (error) { showError(error instanceof Error ? error.message : 'That didn’t work. Try again.'); } finally { setBusy(false); }
  };
  const act = (run: () => void) => () => { run(); onClose(); };
  const options: (false | Action)[] = !manage ? [] : [
    person.role === 'listener' && { icon: Mic, label: person.hand ? 'Let them speak' : 'Invite to speak', run: act(() => room.promote(person.id)) },
    person.role === 'listener' && person.hand && { icon: Hand, label: 'Lower their hand', run: act(() => room.lowerHand(person.id)) },
    person.role === 'speaker' && !person.muted && { icon: MicOff, label: 'Mute', run: act(() => room.forceMute(person.id)) },
    isHost && person.role === 'speaker' && { icon: person.cohost ? ShieldOff : ShieldCheck, label: person.cohost ? 'Stop being co-host' : 'Make co-host', run: act(() => room.setCohost(person.id, !person.cohost)) },
    person.role === 'speaker' && { icon: ArrowDownToLine, label: 'Move to audience', run: act(() => room.demote(person.id)) },
    { icon: UserX, label: 'Remove from space', danger: true, run: act(onRemove) },
  ];
  const actions = options.filter((action): action is Action => !!action);

  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto p-5 sm:p-6" onOpenAutoFocus={event => event.preventDefault()}>
        <div className="flex items-center gap-4 pr-10">
          <SpaceAvatar name={person.name} src={person.avatar} className="h-16 w-16 text-xl" />
          <div className="min-w-0">
            <SheetTitle className="flex items-center gap-1.5"><span className="truncate">{nameOf(person)}</span><VerifiedBadge username={person.name} /></SheetTitle>
            <SheetDescription className="truncate">@{person.name} · {roleOf(person)}</SheetDescription>
          </div>
        </div>
        <div className="mt-5 flex gap-2">
          {!mine && <Button onClick={() => void follow()} disabled={busy} variant={following ? 'outline' : 'default'} className={cn('h-11 flex-1 rounded-full', !following && 'glass-accent')}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : !following && <UserPlus className="mr-2 h-4 w-4" />}{following ? 'Following' : 'Follow'}</Button>}
          <Button asChild variant="outline" className="h-11 flex-1 rounded-full"><Link to={`/profile/${encodeURIComponent(person.name)}`}><UserRound className="mr-2 h-4 w-4" />Profile</Link></Button>
        </div>
        {(actions.length > 0 || !mine) && (
          <ul className="mt-4 divide-y divide-white/[0.07] overflow-hidden rounded-2xl bg-white/[0.05]">
            {actions.map(action => (
              <li key={action.label}><button type="button" onClick={action.run} className={cn('flex h-12 w-full items-center gap-3 px-4 text-left text-sm font-medium transition-colors hover:bg-white/[0.06]', action.danger ? 'text-red-300' : 'text-white/90')}><action.icon size={18} />{action.label}</button></li>
            ))}
            {!mine && <li><button type="button" onClick={act(onReport)} className="flex h-12 w-full items-center gap-3 px-4 text-left text-sm font-medium text-red-300 transition-colors hover:bg-white/[0.06]"><Flag size={18} />Report</button></li>}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
};

/** Everyone in the space, with the people waiting to speak first. */
export const PeopleSheet = ({ room, canModerate, onPerson, onClose }: { room: SpaceRoom; canModerate: boolean; onPerson: (id: string) => void; onClose: () => void }) => {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase().replace(/^@/, '');
  const found = room.members.filter(m => !term || m.name.toLowerCase().includes(term) || nameOf(m).toLowerCase().includes(term));
  const waiting = canModerate ? found.filter(m => m.role === 'listener' && m.hand).sort(byHand) : [];
  const open = found.filter(m => m.role === 'speaker' && !m.muted && !(m.cohost && room.role !== 'host'));
  const groups: [string, SpaceMember[]][] = [
    ['Want to speak', waiting],
    ['Speakers', found.filter(m => m.role !== 'listener').sort((a, b) => Number(b.role === 'host') - Number(a.role === 'host') || Number(!!b.cohost) - Number(!!a.cohost))],
    ['Listeners', found.filter(m => m.role === 'listener' && !waiting.includes(m))],
  ];
  return (
    <Sheet open onOpenChange={value => { if (!value) onClose(); }}>
      <SheetContent side="bottom" className="flex h-[78dvh] flex-col p-0" onOpenAutoFocus={event => event.preventDefault()}>
        <div className="p-5 pb-3">
          <SheetTitle>People · {room.members.length}</SheetTitle>
          <SheetDescription className="sr-only">Everyone in this space</SheetDescription>
          {room.members.length > 8 && (
            <div className="relative mt-4"><Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
              <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find someone" aria-label="Find someone" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="h-11 rounded-full pl-10" /></div>
          )}
        </div>
        <div className="custom-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 pb-5">
          {groups.map(([label, people]) => people.length > 0 && (
            <section key={label} aria-label={label}>
              <div className="mb-1 flex items-center justify-between px-2">
                <h3 className="text-sm font-semibold text-white/60">{label} · {people.length}</h3>
                {label === 'Speakers' && canModerate && open.length > 0 && !term && <button type="button" onClick={() => open.forEach(m => room.forceMute(m.id))} className="h-8 rounded-full px-2 text-xs font-semibold text-lune-200 hover:bg-white/[0.06]">Mute all</button>}
              </div>
              <ul>
                {people.map(m => (
                  <li key={m.id} className="flex items-center gap-1 rounded-2xl pr-2 transition-colors hover:bg-white/[0.05]">
                    <button type="button" onClick={() => onPerson(m.id)} className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left">
                      <SpaceAvatar name={m.name} src={m.avatar} className="h-11 w-11" />
                      <span className="min-w-0"><span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">{nameOf(m)}</span><VerifiedBadge username={m.name} /></span>
                        <span className="block truncate text-xs text-white/50">@{m.name}{m.role === 'host' || m.cohost ? ` · ${roleOf(m)}` : ''}</span></span>
                    </button>
                    {label === 'Want to speak'
                      ? <><Button size="sm" variant="ghost" onClick={() => room.lowerHand(m.id)} className="h-9 rounded-full px-3 text-white/60">Not now</Button><Button size="sm" onClick={() => room.promote(m.id)} className="glass-accent h-9 rounded-full px-4">Let in</Button></>
                      : m.role !== 'listener' && (m.muted ? <MicOff size={16} aria-label="Muted" className="text-white/40" /> : <Mic size={16} aria-label="Mic on" className="text-lune-300" />)}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {found.length === 0 && <p className="py-10 text-center text-sm text-white/45">No one here matches “{query.trim()}”.</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
};
