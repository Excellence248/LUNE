import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ChevronDown, CircleDot, Hand, Loader2, LogOut, MessageCircle, Mic, MicOff, PhoneOff, Settings2, Share2, SmilePlus, Users, Volume2, WifiOff } from 'lucide-react';
import ConfirmDialog, { type Confirm } from '@/components/lune/ConfirmDialog';
import Layout from '@/components/lune/Layout';
import ReportDialog from '@/components/lune/ReportDialog';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import LiveBadge from '@/components/spaces/LiveBadge';
import ShareSpace from '@/components/spaces/ShareSpace';
import SpaceAvatar from '@/components/spaces/SpaceAvatar';
import SpaceChat from '@/components/spaces/SpaceChat';
import { PeopleSheet, PersonSheet, byHand, nameOf, roleOf } from '@/components/spaces/SpacePeople';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import type { ReportTarget } from '@/context/SocialContext';
import { useSpace, type SpaceRoom } from '@/context/SpaceContext';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { useFeatures } from '@/lib/features';
import { recordingType } from '@/lib/spaces/recorder';
import { SPACE_REACTIONS, elapsed, startsLabel, type SpacePreview } from '@/lib/spaces/format';
import type { Reaction, SpaceMember } from '@/lib/spaces/useSpaceRoom';
import { cn } from '@/lib/utils';

/** Listeners shown on the stage before "+12 more". */
const AUDIENCE = 24;

const useWide = () => {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1280px)');
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return wide;
};

const Person = ({ m, speaking, reactions, onOpen }: { m: SpaceMember; speaking: boolean; reactions: Reaction[]; onOpen: () => void }) => {
  const stage = m.role !== 'listener';
  const state = [roleOf(m), stage && (speaking ? 'speaking' : m.muted && 'muted'), m.hand && 'hand raised', m.away && 'away'].filter(Boolean).join(', ');
  return (
    <li>
      <button type="button" onClick={onOpen} aria-label={`${nameOf(m)}, ${state}`} className="flex w-full flex-col items-center gap-2 rounded-2xl text-center">
        <span className={cn('relative transition-opacity', m.away && 'opacity-45')}>
          {speaking && <span aria-hidden className="absolute -inset-1.5 animate-pulse rounded-full bg-lune-400/35 motion-reduce:animate-none" />}
          <SpaceAvatar name={m.name} src={m.avatar} className={cn('relative transition-shadow duration-200', stage ? 'h-[4.5rem] w-[4.5rem] text-2xl sm:h-20 sm:w-20' : 'h-12 w-12 text-base sm:h-14 sm:w-14', speaking && 'ring-[3px] ring-lune-400')} />
          {stage && m.muted && <span className="lune-dark absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-neutral-900/90 text-snow ring-2 ring-background"><MicOff size={13} /></span>}
          {m.hand && <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-neutral-900 ring-2 ring-background"><Hand size={12} /></span>}
          {reactions.map(r => <span key={r.key} aria-hidden className="space-reaction pointer-events-none absolute left-1/2 top-0 text-3xl">{r.emoji}</span>)}
        </span>
        <span className="w-full min-w-0">
          <span className="flex items-center justify-center gap-1"><span className={cn('truncate font-medium text-white', stage ? 'text-sm' : 'text-xs')}>{nameOf(m)}</span><VerifiedBadge username={m.name} /></span>
          {stage && <span className={cn('block text-xs', m.role === 'host' || m.cohost ? 'font-medium text-lune-300' : 'text-white/45')}>{m.away ? 'Away' : roleOf(m)}</span>}
        </span>
      </button>
    </li>
  );
};

/** A centred panel for the moments before and after the room itself. */
const Panel = ({ children }: { children: React.ReactNode }) => (
  <Layout><div className="lune-card mx-auto mt-4 flex max-w-md flex-col items-center px-6 py-10 text-center sm:mt-10">{children}</div></Layout>
);

/** What the space is, before you go in. */
const Lobby = ({ id, onJoin }: { id: string; onJoin: (host: boolean, space?: { title: string; topic: string | null }) => void }) => {
  const { user } = useWallet();
  const { active, room } = useSpace();
  const [space, setSpace] = useState<SpacePreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    let on = true;
    const load = () => api<SpacePreview>(`/api/spaces/${encodeURIComponent(id)}`).then(data => { if (on) { setSpace(data); setFailed(false); } }, () => { if (on) setFailed(true); });
    void load();
    // The page opens by itself when a planned space starts.
    const timer = setInterval(() => void load(), 8000);
    return () => { on = false; clearInterval(timer); };
  }, [id]);

  if (!space) return <Panel>{failed ? <p className="text-white/60">This space couldn’t be loaded. Trying again…</p> : <p role="status" className="flex items-center gap-2 text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Opening the space…</p>}</Panel>;
  if (space.state === 'over') return (
    <Panel>
      <Volume2 size={28} className="text-lune-300" /><h1 className="mt-4 text-2xl font-bold">This space has ended</h1>
      <p className="mt-2 text-white/60">There may be others live right now.</p>
      <Button asChild className="glass-accent mt-6 h-11 rounded-full px-6"><Link to="/spaces">See live spaces</Link></Button>
    </Panel>
  );
  const mine = space.hostId === user?.id;
  return (
    <Panel>
      {space.state === 'live' ? <LiveBadge since={space.startedAt} /> : <p className="text-sm font-semibold text-lune-300">{startsLabel(space.startsAt)}</p>}
      <SpaceAvatar name={space.hostName} src={space.hostAvatar} className="mt-5 h-20 w-20 text-3xl" />
      <h1 className="mt-4 text-balance text-2xl font-bold leading-tight">{space.title}</h1>
      <p className="mt-2 flex items-center gap-1 text-white/60">Hosted by <Link to={`/profile/${encodeURIComponent(space.hostName)}`} className="font-medium text-white/85 hover:underline">@{space.hostName}</Link><VerifiedBadge username={space.hostName} /></p>
      {space.state === 'live' && <p className="mt-1 flex items-center gap-1.5 text-sm text-white/50"><Users size={14} aria-hidden />{space.people} {space.people === 1 ? 'person' : 'people'} here</p>}
      {active && active.id !== id && <p className="mt-4 text-sm text-amber-200">{active.host ? 'Joining ends the space you’re hosting now.' : `You’ll leave “${room?.roomTitle || active.title || 'the space you’re in'}”.`}</p>}
      <div className="mt-7 flex w-full flex-col gap-2">
        {!user ? <><Button asChild className="glass-accent h-12 rounded-full"><Link to="/signin">Log in to listen</Link></Button><Button asChild variant="outline" className="h-12 rounded-full"><Link to="/signup">Create account</Link></Button></>
          : mine ? <Button onClick={() => onJoin(true, space)} className="glass-accent h-12 rounded-full text-base"><Mic className="mr-2 h-4 w-4" />{space.state === 'live' ? 'Go back to hosting' : 'Start now'}</Button>
            : space.state === 'live' ? <Button onClick={() => onJoin(false)} className="glass-accent h-12 rounded-full text-base">Start listening</Button>
              : <p className="text-sm text-white/60">It opens here when the host starts. You can set a reminder on the Spaces page.</p>}
        {user && <Button variant="outline" onClick={() => setSharing(true)} className="h-12 rounded-full"><Share2 className="mr-2 h-4 w-4" />Invite people</Button>}
      </div>
      {space.state === 'live' && !mine && user && <p className="mt-4 text-xs text-white/45">You join as a listener, with your microphone off.</p>}
      {sharing && <ShareSpace id={id} title={space.title} live={space.state === 'live'} onClose={() => setSharing(false)} />}
    </Panel>
  );
};

const Over = ({ room, onDone }: { room: SpaceRoom; onDone: () => void }) => {
  const navigate = useNavigate();
  const { info } = room;
  const host = room.role === 'host';
  const failed = room.status === 'error';
  return (
    <Panel>
      <Volume2 size={28} className="text-lune-300" />
      <h1 className="mt-4 text-2xl font-bold">{failed ? (info ? 'You’re no longer in this space' : host ? 'Couldn’t start the space' : 'Couldn’t join the space') : 'Space ended'}</h1>
      <p role={failed ? 'alert' : undefined} className="mt-2 text-white/60">{room.error || (host ? `That’s a wrap on “${room.roomTitle}”.` : 'Thanks for listening.')}</p>
      {host && !failed && info && (
        <dl className="mt-6 grid w-full grid-cols-2 gap-2">
          <div className="rounded-2xl bg-white/[0.05] p-4"><dd className="font-display text-2xl font-bold tabular-nums">{elapsed(room.endedAt - info.startedAt)}</dd><dt className="mt-0.5 text-xs text-white/50">Time live</dt></div>
          <div className="rounded-2xl bg-white/[0.05] p-4"><dd className="font-display text-2xl font-bold tabular-nums">{info.peak}</dd><dt className="mt-0.5 text-xs text-white/50">Most people at once</dt></div>
        </dl>
      )}
      {room.replay.state === 'saving' && <p role="status" className="mt-6 flex items-center gap-2 text-sm text-white/70"><Loader2 className="h-4 w-4 animate-spin" />Saving your recording. Keep Lune open…</p>}
      {room.replay.state === 'failed' && <p className="mt-6 text-sm text-white/60">The end of your recording couldn’t be sent. What arrived shows up on the Spaces page within a few minutes.</p>}
      {room.replay.state === 'saved' && <Button asChild className="glass-accent mt-7 h-11 rounded-full px-6"><Link to={`/spaces/replay/${room.replay.id}`} onClick={onDone}>Listen to the recording</Link></Button>}
      <Button onClick={() => { onDone(); navigate('/spaces', { replace: true }); }} variant={room.replay.state === 'saved' ? 'outline' : 'default'} className={cn('h-11 rounded-full px-6', room.replay.state === 'saved' ? 'mt-2' : 'glass-accent mt-7')}>Back to Spaces</Button>
    </Panel>
  );
};

const Room = ({ id, room, me }: { id: string; room: SpaceRoom; me: string }) => {
  const space = useSpace();
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useWide();
  const [sheet, setSheet] = useState<'chat' | 'people' | 'share' | 'settings' | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [emojis, setEmojis] = useState(false);

  const { news } = useFeatures();
  const { info, members } = room;
  const recording = !!info?.recording || room.replay.state === 'on';
  const onStage = room.role === 'speaker';
  const isHost = room.role === 'host';
  const canModerate = isHost || !!members.find(m => m.id === me)?.cohost;
  const speakers = members.filter(m => m.role !== 'listener').sort((a, b) => Number(b.role === 'host') - Number(a.role === 'host') || Number(!!b.cohost) - Number(!!a.cohost));
  const listeners = members.filter(m => m.role === 'listener').sort((a, b) => Number(b.hand) - Number(a.hand) || byHand(a, b));
  const waiting = listeners.filter(m => m.hand);
  const person = personId ? members.find(m => m.id === personId) : undefined;
  const title = room.roomTitle || space.active?.title || 'Audio space';
  const connecting = room.status === 'connecting';

  // Messages that arrived while the chat was out of sight.
  const chatOpen = wide || sheet === 'chat';
  const lastLine = room.chat[room.chat.length - 1]?.id;
  const seen = useRef<string | undefined>(lastLine);
  if (chatOpen) seen.current = lastLine;
  const unread = chatOpen ? 0 : room.chat.length - 1 - room.chat.findIndex(line => line.id === seen.current);

  // Keep listening while you look around the app; the mini-player brings you back.
  // Go back only if the previous page was inside Lune (opened from a link or a notification, go to the list).
  const minimize = () => { if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1); else navigate('/spaces'); };
  const leave = () => {
    if (isHost) setConfirm({ title: 'End this space?', description: 'It stops for everyone. To keep it going while you look around Lune, minimize it instead.', action: 'End for everyone', run: async () => { room.end(); } });
    else { space.leave(false); navigate('/spaces', { replace: true }); }
  };
  const openPerson = (next: string) => { setSheet(null); setPersonId(next); };
  const removePerson = (m: SpaceMember) => setConfirm({ title: `Remove ${nameOf(m)}?`, description: 'They leave now and can’t come back to this space.', action: 'Remove', run: async () => { room.remove(m.id); } });

  const chat = <SpaceChat lines={room.chat} me={me} members={members} closed={info?.chat === false} canModerate={canModerate} onSend={room.say} onRemove={room.unsay} onPerson={openPerson} />;
  const round = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/10';
  const grid = (people: SpaceMember[], className: string) => (
    <ul className={cn('grid', className)}>
      {people.map(m => <Person key={m.id} m={m} speaking={room.speaking.includes(m.id)} reactions={room.reactions.filter(r => r.from === m.id)} onOpen={() => openPerson(m.id)} />)}
    </ul>
  );

  return (
    <Layout>
      <div className={cn('mx-auto', wide ? 'grid max-w-6xl grid-cols-[minmax(0,1fr)_22rem] gap-6' : 'max-w-3xl')}>
        <div className="pb-28">
          <div className="flex items-center gap-2">
            <button type="button" onClick={minimize} aria-label="Minimize and keep listening" title="Minimize and keep listening" className="glass flex h-11 w-11 items-center justify-center rounded-full"><ChevronDown size={20} /></button>
            <span className="flex flex-1 items-center gap-2 pl-1">
              {connecting ? <span role="status" className="flex items-center gap-2 text-sm text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Connecting…</span> : <LiveBadge since={info?.startedAt} />}
              {recording && <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-red-500 px-2.5 text-xs font-semibold text-snow"><CircleDot size={12} aria-hidden />Rec<span className="sr-only">ording this space</span></span>}
              {info?.topic && <span className="hidden h-7 items-center rounded-full bg-white/[0.07] px-2.5 text-xs font-medium text-white/65 min-[420px]:inline-flex">{info.topic}</span>}
            </span>
            {isHost && info && <button type="button" onClick={() => setSheet('settings')} aria-label="Space settings" className="glass flex h-11 w-11 items-center justify-center rounded-full"><Settings2 size={18} /></button>}
            <button type="button" onClick={() => setSheet('share')} className="glass flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"><Share2 size={16} />Invite</button>
          </div>
          <h1 className="mt-5 text-balance text-2xl font-bold leading-tight sm:text-4xl">{title}</h1>

          <div className="mt-4 space-y-3 empty:hidden">
            {room.offline && <p role="status" className="flex items-center gap-2 rounded-2xl bg-amber-400/15 px-4 py-3 text-sm text-amber-100"><WifiOff size={16} />Connection lost. Reconnecting…</p>}
            {!room.offline && !isHost && members.some(m => m.role === 'host' && m.away) && <p role="status" className="rounded-2xl bg-white/[0.06] px-4 py-3 text-sm text-white/75">The host stepped away. The space stays open for a few minutes while they come back.</p>}
            {room.error && <p role="alert" className="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-200">{room.error}</p>}
            {room.audioBlocked && <button type="button" onClick={room.resumeAudio} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-amber-400/15 text-sm font-semibold text-amber-100"><Volume2 size={18} />Tap to hear the space</button>}
            {recording && onStage && room.agreed === null && (
              <div role="alertdialog" aria-label="This space is being recorded" className="glass-strong flex flex-wrap items-center gap-3 rounded-3xl p-4">
                <p className="min-w-[12rem] flex-1 text-sm"><span className="block font-semibold">This space is being recorded</span><span className="text-white/60">Anyone can replay it for 30 days. Your voice is left out unless you say yes.</span></p>
                <Button variant="ghost" onClick={() => room.agreeToRecording(false)} className="h-10 rounded-full">Leave me out</Button>
                <Button onClick={() => room.agreeToRecording(true)} className="glass-accent h-10 rounded-full px-5">Include me</Button>
              </div>
            )}
            {recording && onStage && room.agreed !== null && (
              <p className="flex items-center gap-2 rounded-2xl bg-white/[0.06] py-1.5 pl-4 pr-2 text-sm text-white/75"><span className="flex-1">{room.agreed ? 'Your voice is in the recording.' : 'Your voice isn’t in the recording.'}</span><button type="button" onClick={() => room.agreeToRecording(!room.agreed)} className="h-10 rounded-full px-3 font-semibold text-lune-200 hover:bg-white/10">{room.agreed ? 'Leave me out' : 'Include me'}</button></p>
            )}
            {recording && room.role === 'listener' && <p className="text-sm text-white/55">This space is being recorded. Listeners and the chat aren’t in it.</p>}
            {room.invited && (
              <div role="alertdialog" aria-label="You’re invited to speak" className="glass-strong flex flex-wrap items-center gap-3 rounded-3xl p-4">
                <p className="min-w-[10rem] flex-1 text-sm"><span className="block font-semibold">You’re invited to speak</span><span className="text-white/60">You’ll start muted.</span></p>
                <Button variant="ghost" onClick={() => room.answerInvite(false)} className="h-10 rounded-full">No thanks</Button>
                <Button onClick={() => room.answerInvite(true)} className="glass-accent h-10 rounded-full px-5">Join the stage</Button>
              </div>
            )}
            {canModerate && waiting.length > 0 && (
              <button type="button" onClick={() => setSheet('people')} className="flex w-full items-center gap-3 rounded-2xl bg-amber-400/15 px-4 py-3 text-left text-sm text-amber-100">
                <Hand size={18} /><span className="min-w-0 flex-1 truncate font-medium">{waiting.length === 1 ? `${nameOf(waiting[0])} wants to speak` : `${waiting.length} people want to speak`}</span><span className="font-semibold">See</span>
              </button>
            )}
          </div>

          <section aria-label="Speakers" className="lune-card mt-5 px-3 py-6 sm:p-8">{grid(speakers, 'grid-cols-3 gap-x-2 gap-y-6 sm:grid-cols-4')}</section>

          <section aria-label="Listeners" className="mt-7 px-1">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white/60">Listening · {listeners.length}</h2>
              <button type="button" onClick={() => setSheet('people')} className="h-9 rounded-full px-3 text-sm font-semibold text-lune-200 hover:bg-white/[0.06]">See everyone</button>
            </div>
            {listeners.length === 0 ? <p className="text-sm text-white/45">{isHost ? 'No one else is here yet. Invite people to get started.' : 'Everyone here is on stage.'}</p> : grid(listeners.slice(0, AUDIENCE), 'grid-cols-4 gap-x-2 gap-y-5 sm:grid-cols-6')}
            {listeners.length > AUDIENCE && <button type="button" onClick={() => setSheet('people')} className="mt-5 h-10 w-full rounded-full bg-white/[0.05] text-sm font-medium text-white/70 hover:bg-white/10">and {listeners.length - AUDIENCE} more</button>}
          </section>
        </div>
        {wide && (
          <aside aria-label="Live chat" className="glass-soft sticky top-24 flex h-[calc(100dvh-8rem)] flex-col overflow-hidden rounded-3xl">
            <h2 className="border-b border-white/[0.07] px-4 py-3.5 font-semibold">Live chat</h2>{chat}
          </aside>
        )}
      </div>

      <div className={cn('kb-hide pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-3 lg:bottom-6 lg:pl-72', wide && 'xl:pr-[23.5rem]')}>
        <div role="toolbar" aria-label="Space controls" className="glass-strong pointer-events-auto flex items-center gap-1 rounded-full p-1.5">
          {room.role !== 'listener' ? (
            <button type="button" onClick={room.toggleMute} aria-pressed={!room.muted} className={cn('flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold', room.muted ? 'bg-white/10 text-white' : 'glass-accent')}>{room.muted ? <MicOff size={18} /> : <Mic size={18} />}{room.muted ? 'Unmute' : 'Mute'}</button>
          ) : info?.requests === false && !room.hand ? (
            <span className="px-4 text-sm text-white/60">Listening</span>
          ) : (
            <button type="button" onClick={room.raiseHand} disabled={connecting} aria-pressed={room.hand} className={cn('flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50', room.hand ? 'bg-amber-400 text-neutral-900' : 'bg-white/10 text-white')}><Hand size={18} />{room.hand ? 'Lower hand' : 'Ask to speak'}</button>
          )}
          <Popover open={emojis} onOpenChange={setEmojis}>
            <PopoverTrigger asChild><button type="button" aria-label="React" className={round}><SmilePlus size={20} /></button></PopoverTrigger>
            <PopoverContent side="top" sideOffset={14} className="glass-strong flex w-auto gap-0.5 rounded-full p-1.5">
              {SPACE_REACTIONS.map(emoji => <button key={emoji} type="button" aria-label={`React with ${emoji}`} onClick={() => room.react(emoji)} className="flex h-11 w-11 items-center justify-center rounded-full text-2xl transition-transform hover:bg-white/10 active:scale-125">{emoji}</button>)}
            </PopoverContent>
          </Popover>
          {!wide && <button type="button" onClick={() => setSheet('chat')} aria-label={unread ? `Chat, ${unread} new` : 'Chat'} className={cn(round, 'relative')}><MessageCircle size={20} />{unread > 0 && <span aria-hidden className="absolute right-1 top-1 min-w-[1.1rem] rounded-full bg-lune-500 px-1 text-center text-[10px] font-semibold leading-[1.1rem] text-snow">{unread > 9 ? '9+' : unread}</span>}</button>}
          <button type="button" onClick={leave} aria-label={isHost ? 'End space' : 'Leave'} title={isHost ? 'End space' : 'Leave'} className={cn(round, 'bg-red-500/20 text-red-300 hover:bg-red-500/30')}>{isHost ? <PhoneOff size={19} /> : <LogOut size={19} />}</button>
        </div>
      </div>

      {sheet === 'chat' && !wide && (
        <Sheet open onOpenChange={open => { if (!open) setSheet(null); }}>
          <SheetContent side="bottom" className="flex h-[70dvh] flex-col p-0" onOpenAutoFocus={event => event.preventDefault()}>
            <SheetTitle className="border-b border-white/[0.07] px-5 py-4">Live chat</SheetTitle><SheetDescription className="sr-only">Messages from people in this space</SheetDescription>{chat}
          </SheetContent>
        </Sheet>
      )}
      {sheet === 'people' && <PeopleSheet room={room} canModerate={canModerate} onPerson={openPerson} onClose={() => setSheet(null)} />}
      {sheet === 'share' && <ShareSpace id={id} title={title} live onClose={() => setSheet(null)} />}
      {sheet === 'settings' && info && (
        <Sheet open onOpenChange={open => { if (!open) setSheet(null); }}>
          <SheetContent side="bottom" className="p-5 sm:p-6">
            <SheetTitle>Space settings</SheetTitle><SheetDescription className="mt-1">Changes apply straight away.</SheetDescription>
            <div className="mt-5 space-y-5">
              <label className="flex items-center justify-between gap-4"><span><span className="block text-sm font-medium">People can ask to speak</span><span className="block text-xs text-white/50">You can still invite anyone.</span></span><Switch checked={info.requests} onCheckedChange={requests => room.setOptions({ requests })} aria-label="People can ask to speak" /></label>
              <label className="flex items-center justify-between gap-4"><span><span className="block text-sm font-medium">Live chat</span><span className="block text-xs text-white/50">When off, only you and co-hosts can write.</span></span><Switch checked={info.chat} onCheckedChange={value => room.setOptions({ chat: value })} aria-label="Live chat" /></label>
              {news && recordingType() && <label className="flex items-center justify-between gap-4"><span><span className="block text-sm font-medium">Record this space</span><span className="block text-xs text-white/50">Anyone can replay it for 30 days. Everyone sees that it’s on, and only speakers who say yes are heard in it.</span></span><Switch checked={room.replay.state === 'on' || room.replay.state === 'starting'} disabled={room.replay.state === 'starting' || room.replay.state === 'saving'} onCheckedChange={room.record} aria-label="Record this space" /></label>}
            </div>
          </SheetContent>
        </Sheet>
      )}
      {person && <PersonSheet person={person} me={me} room={room} canModerate={canModerate} onReport={() => setReporting({ type: 'profile', id: person.id, label: `@${person.name}` })} onRemove={() => removePerson(person)} onClose={() => setPersonId(null)} />}
      {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
    </Layout>
  );
};

const LiveSpace = () => {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading } = useWallet();
  const state = location.state as { host?: boolean; title?: string; topic?: string | null; chat?: boolean; requests?: boolean; record?: boolean } | null;
  // The space runs at the app level, so it keeps playing (in a mini-player) when you leave this page.
  const space = useSpace();
  const here = space.active?.id === id;

  const join = (host: boolean, details?: { title?: string; topic?: string | null; chat?: boolean; requests?: boolean; record?: boolean }) => {
    if (space.active && !here) space.leave(space.active.host);
    space.join({ id, host, title: details?.title, topic: details?.topic, chat: details?.chat, requests: details?.requests, record: details?.record });
  };
  // Starting a space joins it straight away; listeners tap first (browsers only allow sound after a tap).
  // The request is then forgotten, so coming back to this page later can't start an ended space again.
  useEffect(() => {
    if (!state?.host || !user) return;
    if (!here) join(true, state);
    navigate(location.pathname, { replace: true, state: null });
  }, [state?.host, user?.id, id]);

  if ((loading && !user) || state?.host) return <Panel><p role="status" className="flex items-center gap-2 text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Getting ready…</p></Panel>;
  if (!user || !here) return <Lobby id={id} onJoin={join} />;
  const room = space.room;
  if (!room) return <Panel><p role="status" className="flex items-center gap-2 text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Connecting…</p></Panel>;
  if (room.status === 'ended' || room.status === 'error') return <Over room={room} onDone={space.dismiss} />;
  return <Room id={id} room={room} me={user.id} />;
};

export default LiveSpace;
