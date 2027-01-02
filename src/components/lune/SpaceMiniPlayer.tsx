import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Hand, Maximize2, Mic, MicOff, Radio, X } from 'lucide-react';
import { useSpace } from '@/context/SpaceContext';
import { cn } from '@/lib/utils';
import ConfirmDialog from '@/components/lune/ConfirmDialog';
import SpaceAvatar from '@/components/spaces/SpaceAvatar';

/**
 * The space you are listening to, small and floating, on every page except the space itself. Tap it to
 * go back in; mute or raise your hand, or leave, without opening it.
 */
const SpaceMiniPlayer = () => {
  const { active, room, leave, dismiss } = useSpace();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [ending, setEnding] = useState(false);
  const ended = room?.status === 'ended' || room?.status === 'error';

  // A space that ended while you were elsewhere says so briefly, then goes away.
  useEffect(() => {
    if (!ended) return;
    const timer = window.setTimeout(dismiss, 6000);
    return () => window.clearTimeout(timer);
  }, [ended, dismiss]);

  // Hidden on the space itself, and while a chat is open (so it never covers the message box). The audio keeps playing.
  if (!active || pathname === `/spaces/${active.id}` || pathname.startsWith('/messages/')) return null;

  const speakers = (room?.members ?? []).filter(member => member.role !== 'listener');
  const talking = speakers.filter(member => room?.speaking.includes(member.id));
  const shown = (talking.length ? talking : speakers).slice(0, 3);
  const isSpeaker = room ? room.role !== 'listener' : active.host;
  const open = () => navigate(`/spaces/${active.id}`);

  return (
    <div className="kb-hide fixed inset-x-3 bottom-[5.5rem] z-[55] flex justify-center lg:inset-x-auto lg:bottom-6 lg:right-6">
      <div role="region" aria-label="Space you are listening to" className="glass-strong flex w-full max-w-md items-center gap-3 rounded-full p-2 pl-3">
        <button type="button" onClick={open} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Open the space">
          <div className="flex shrink-0 -space-x-3">
            {shown.length ? shown.map(member => (
              <span key={member.id} className={cn('rounded-full ring-2 transition-shadow', room?.speaking.includes(member.id) ? 'ring-lune-400' : 'ring-background')}>
                <SpaceAvatar name={member.name} src={member.avatar} className="h-9 w-9" />
              </span>
            )) : <span className="flex h-9 w-9 items-center justify-center rounded-full bg-lune-500/30 text-lune-200"><Radio size={18} /></span>}
          </div>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-lune-200">
              {ended ? 'Space ended' : room?.invited ? 'You’re invited to speak' : room?.offline ? 'Reconnecting…' : room?.status === 'live' ? <><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />Live</> : 'Connecting…'}
            </span>
            <span className="block truncate text-sm font-semibold text-white">{room?.roomTitle || active.title || 'Audio space'}</span>
            {talking.length > 0 && <span className="block truncate text-xs text-white/50">{talking.map(member => member.display || member.name).join(', ')} speaking</span>}
          </span>
        </button>
        {!ended && room && (isSpeaker ? (
          <button type="button" onClick={room.toggleMute} aria-label={room.muted ? 'Unmute your mic' : 'Mute your mic'} aria-pressed={!room.muted}
            className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors', room.muted ? 'border-white/15 text-white/70' : 'border-lune-300/50 bg-lune-500/40 text-white')}>
            {room.muted ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
        ) : (room.hand || room.info?.requests !== false) && (
          <button type="button" onClick={room.raiseHand} aria-label={room.hand ? 'Lower your hand' : 'Ask to speak'} aria-pressed={room.hand}
            className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors', room.hand ? 'border-amber-300/60 bg-amber-400/25 text-amber-100' : 'border-white/15 text-white/70')}>
            <Hand size={18} />
          </button>
        ))}
        <button type="button" onClick={open} aria-label="Open the space" className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70 hover:text-white sm:flex"><Maximize2 size={16} /></button>
        <button type="button" onClick={() => (ended ? dismiss() : active.host ? setEnding(true) : leave(false))} aria-label={ended ? 'Close' : active.host ? 'End the space' : 'Leave the space'}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70 hover:border-red-400/50 hover:text-red-300"><X size={18} /></button>
      </div>
      {ending && !ended && <ConfirmDialog confirm={{ title: 'End this space?', description: 'It stops for everyone. Keep browsing to leave it running.', action: 'End for everyone', run: async () => { leave(true); } }} onClose={() => setEnding(false)} />}
    </div>
  );
};

export default SpaceMiniPlayer;
