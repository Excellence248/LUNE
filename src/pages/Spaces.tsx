import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, BellRing, CalendarClock, Headphones, Mic, Radio, Share2, Trash2, Users } from 'lucide-react';
import ConfirmDialog, { type Confirm } from '@/components/lune/ConfirmDialog';
import Layout from '@/components/lune/Layout';
import { EmptyState, PageHeader } from '@/components/lune/Brand';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import LiveBadge from '@/components/spaces/LiveBadge';
import Replays from '@/components/spaces/Replays';
import ShareSpace from '@/components/spaces/ShareSpace';
import SpaceAvatar from '@/components/spaces/SpaceAvatar';
import StartSpace from '@/components/spaces/StartSpace';
import { Button } from '@/components/ui/button';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { startsLabel, type PlannedSpace } from '@/lib/spaces/format';
import { useSpacesLobby, type LobbySpace } from '@/lib/spaces/useSpaceRoom';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';

const LiveCard = ({ space }: { space: LobbySpace }) => (
  <li>
    <Link to={`/spaces/${space.id}`} className="lune-card lune-card-hover flex h-full flex-col gap-4 p-5">
      <span className="flex items-center gap-2">
        <LiveBadge since={space.startedAt} />
        {space.topic && <span className="inline-flex h-7 items-center rounded-full bg-white/[0.07] px-2.5 text-xs font-medium text-white/65">{space.topic}</span>}
      </span>
      <span className="line-clamp-2 font-display text-lg font-semibold leading-snug text-white">{space.title}</span>
      <span className="mt-auto flex items-center gap-3">
        <span className="flex shrink-0 -space-x-2.5">
          {[{ name: space.hostName, avatar: space.hostAvatar }, ...(space.faces ?? []).slice(0, 3)].map((face, index) => <SpaceAvatar key={`${face.name}${index}`} name={face.name} src={face.avatar} className="h-9 w-9 text-xs ring-2 ring-background" />)}
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-1 text-sm text-white/60"><span className="truncate">@{space.hostName}</span><VerifiedBadge username={space.hostName} /></span>
        <span className="flex shrink-0 items-center gap-1 text-sm tabular-nums text-white/60"><Users size={14} aria-hidden />{space.listeners + 1}<span className="sr-only"> people here</span></span>
      </span>
    </Link>
  </li>
);

const Spaces = () => {
  const { user } = useWallet();
  const navigate = useNavigate();
  const { spaces, connected } = useSpacesLobby();
  const [starting, setStarting] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [planned, setPlanned] = useState<{ available: boolean; items: PlannedSpace[] }>({ available: false, items: [] });
  const [sharing, setSharing] = useState<PlannedSpace | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const loadPlanned = useCallback(() => api<{ available: boolean; items: PlannedSpace[] }>('/api/spaces/scheduled').then(setPlanned, () => undefined), []);
  useEffect(() => { void loadPlanned(); const timer = setInterval(() => void loadPlanned(), 60_000); return () => clearInterval(timer); }, [loadPlanned, user?.id]);

  const topics = useMemo(() => [...new Set(spaces.flatMap(space => space.topic || []))].sort(), [spaces]);
  // The last space about the chosen topic ended: show everything again.
  const chosen = topic && topics.includes(topic) ? topic : null;
  const live = chosen ? spaces.filter(space => space.topic === chosen) : spaces;

  const remind = async (space: PlannedSpace) => {
    if (!user) { navigate('/signin'); return; }
    const on = !space.reminded;
    const set = (value: boolean) => setPlanned(list => ({ ...list, items: list.items.map(item => (item.id === space.id && item.reminded !== value ? { ...item, reminded: value, waiting: Math.max(0, item.waiting + (value ? 1 : -1)) } : item)) }));
    set(on);
    try {
      await api(`/api/spaces/scheduled/${space.id}/remind`, { method: 'POST', body: { on } });
      if (on) showSuccess('We’ll tell you when it starts.');
    } catch (error) { set(!on); showError(error instanceof Error ? error.message : 'That didn’t work. Try again.'); }
  };
  const cancel = (space: PlannedSpace) => setConfirm({
    title: 'Cancel this space?', description: `“${space.title}” comes off the list, and nobody gets a reminder.`, action: 'Cancel space',
    run: async () => { await api(`/api/spaces/scheduled/${space.id}`, { method: 'DELETE' }); await loadPlanned(); },
  });
  const startPlanned = (space: PlannedSpace) => navigate(`/spaces/${space.id}`, { state: { host: true, title: space.title, topic: space.topic } });

  const startButton = user
    ? <Button onClick={() => setStarting(true)} className="glass-accent h-11 rounded-full px-6"><Mic className="mr-2 h-4 w-4" />Start a space</Button>
    : <Button asChild className="glass-accent h-11 rounded-full px-6"><Link to="/signin">Log in to join</Link></Button>;

  return (
    <Layout>
      <div className="mx-auto max-w-5xl">
        <PageHeader eyebrow="Live audio" icon={Radio} title="Spaces" description="Drop into a live conversation, or open your own." actions={startButton} />

        <section aria-labelledby="live-now">
          <h2 id="live-now" className="mb-4 font-display text-xl font-semibold">Live now</h2>
          {topics.length > 1 && (
            <div role="group" aria-label="Filter by topic" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0">
              {[null, ...topics].map(item => (
                <button key={item ?? 'all'} type="button" aria-pressed={chosen === item} onClick={() => setTopic(item)}
                  className={cn('h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors', chosen === item ? 'border-lune-400/60 bg-lune-500/25 text-white' : 'border-white/10 text-white/60 hover:bg-white/[0.06]')}>{item ?? 'All'}</button>
              ))}
            </div>
          )}
          {live.length === 0 ? (
            <div className="lune-card"><EmptyState icon={Headphones} title={connected ? 'It’s quiet right now' : 'Looking for live spaces…'}>{connected && 'Start a space and people who follow you can join straight away.'}</EmptyState></div>
          ) : <ul className="grid gap-4 md:grid-cols-2">{live.map(space => <LiveCard key={space.id} space={space} />)}</ul>}
        </section>

        {planned.available && planned.items.length > 0 && (
          <section aria-labelledby="coming-up" className="mt-10">
            <h2 id="coming-up" className="mb-4 font-display text-xl font-semibold">Coming up</h2>
            <ul className="lune-card divide-y divide-white/[0.07] overflow-hidden">
              {planned.items.map(space => {
                const mine = space.hostId === user?.id;
                return (
                  <li key={space.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
                    <Link to={`/spaces/${space.id}`} className="flex min-w-0 flex-1 items-center gap-4">
                      <SpaceAvatar name={space.hostName} src={space.hostAvatar} className="h-12 w-12 shrink-0" />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-lune-300"><CalendarClock size={13} aria-hidden />{startsLabel(space.startsAt)}</span>
                        <span className="mt-0.5 block truncate font-semibold text-white">{space.title}</span>
                        <span className="flex items-center gap-1 text-sm text-white/50"><span className="truncate">@{space.hostName}</span><VerifiedBadge username={space.hostName} />{space.waiting > 0 && <span className="shrink-0">· {space.waiting} waiting</span>}</span>
                      </span>
                    </Link>
                    <div className="flex shrink-0 items-center gap-2">
                      {mine
                        ? <><Button onClick={() => startPlanned(space)} className="glass-accent h-10 flex-1 rounded-full px-5 sm:flex-none">Start now</Button>
                            <Button variant="outline" size="icon" aria-label="Cancel this space" onClick={() => cancel(space)} className="h-10 w-10 rounded-full"><Trash2 size={16} /></Button></>
                        : <Button variant="outline" aria-pressed={space.reminded} onClick={() => void remind(space)} className={cn('h-10 flex-1 rounded-full px-5 sm:flex-none', space.reminded && 'border-lune-400/50 bg-lune-500/20')}>{space.reminded ? <BellRing className="mr-2 h-4 w-4" /> : <Bell className="mr-2 h-4 w-4" />}{space.reminded ? 'Reminder set' : 'Remind me'}</Button>}
                      {user && <Button variant="outline" size="icon" aria-label="Invite people" onClick={() => setSharing(space)} className="h-10 w-10 rounded-full"><Share2 size={16} /></Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <Replays />
      </div>
      {starting && <StartSpace canPlan={planned.available} onClose={() => setStarting(false)} onPlanned={() => void loadPlanned()} />}
      {sharing && <ShareSpace id={sharing.id} title={sharing.title} live={false} onClose={() => setSharing(null)} />}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
    </Layout>
  );
};

export default Spaces;
