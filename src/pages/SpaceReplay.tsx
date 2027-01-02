import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import { ArrowLeft, Flag, Loader2, Pause, Play, RotateCcw, RotateCw, Share2, Trash2 } from 'lucide-react';
import ConfirmDialog, { type Confirm } from '@/components/lune/ConfirmDialog';
import Layout from '@/components/lune/Layout';
import ReportDialog from '@/components/lune/ReportDialog';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import SpaceAvatar from '@/components/spaces/SpaceAvatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { copyText, shareLink } from '@/lib/clipboard';
import { elapsed, type SpaceReplay as Replay } from '@/lib/spaces/format';
import { showError, showSuccess } from '@/utils/toast';

const RATES = [1, 1.25, 1.5, 2];

/** Listening to a recorded space. */
const SpaceReplay = () => {
  const { id = '' } = useParams();
  const { user } = useWallet();
  const navigate = useNavigate();
  const [item, setItem] = useState<(Replay & { until: string; can_remove: boolean }) | null>(null);
  const [failed, setFailed] = useState('');
  const sound = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [at, setAt] = useState(0);
  const [dragging, setDragging] = useState<number | null>(null);
  const [rate, setRate] = useState(1);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [reporting, setReporting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [why, setWhy] = useState('');

  useEffect(() => {
    let on = true;
    setItem(null); setFailed('');
    api<Replay & { until: string; can_remove: boolean }>(`/api/recordings/${encodeURIComponent(id)}`).then(data => { if (on) setItem(data); }, cause => { if (on) setFailed(cause instanceof Error ? cause.message : 'This recording could not be loaded.'); });
    return () => { on = false; };
  }, [id, user?.id]);

  // The lock screen shows what is playing, with its own play and skip buttons.
  useEffect(() => {
    const media = navigator.mediaSession;
    if (!item || !media || typeof MediaMetadata === 'undefined') return;
    media.metadata = new MediaMetadata({ title: item.title, artist: `@${item.host_name}`, album: 'Lune Spaces' });
    const actions: [MediaSessionAction, () => void][] = [['play', () => void sound.current?.play()], ['pause', () => sound.current?.pause()], ['seekbackward', () => skip(-15)], ['seekforward', () => skip(15)]];
    actions.forEach(([action, run]) => { try { media.setActionHandler(action, run); } catch { /* not supported */ } });
    return () => { media.metadata = null; actions.forEach(([action]) => { try { media.setActionHandler(action, null); } catch { /* not supported */ } }); };
  }, [item]);

  if (failed || !item) return (
    <Layout><div className="lune-card mx-auto mt-4 flex max-w-md flex-col items-center px-6 py-10 text-center sm:mt-10">
      {failed ? <><h1 className="text-2xl font-bold">Can’t play this</h1><p className="mt-2 text-white/60">{failed} Recordings are kept for 30 days.</p><Button asChild className="glass-accent mt-6 h-11 rounded-full px-6"><Link to="/spaces">See spaces</Link></Button></>
        : <p role="status" className="flex items-center gap-2 text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Opening the recording…</p>}
    </div></Layout>
  );

  // The file itself doesn't always say how long it is; the server does.
  const total = item.duration_ms / 1000;
  const go = (to: number) => { const el = sound.current; if (!el) return; const next = Math.min(Math.max(0, to), Math.max(0, total - 0.5)); el.currentTime = next; setAt(next); };
  function skip(by: number) { go((sound.current?.currentTime ?? 0) + by); }
  const toggle = () => { const el = sound.current; if (!el) return; if (el.paused) { setLoading(true); el.play().catch(() => { setLoading(false); showError('It couldn’t be played. Check your connection and try again.'); }); } else el.pause(); };
  const faster = () => { const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]; setRate(next); if (sound.current) sound.current.playbackRate = next; };
  const share = async () => { if (!(await shareLink(item.title, window.location.href))) { if (await copyText(window.location.href)) showSuccess('Link copied'); } };
  const mine = item.host_id === user?.id;
  const shown = dragging ?? at;
  const round = 'glass flex h-11 w-11 items-center justify-center rounded-full';

  return (
    <Layout>
      <div className="mx-auto max-w-xl">
        <div className="flex items-center gap-2">
          <Link to="/spaces" aria-label="Back to Spaces" className={round}><ArrowLeft size={18} /></Link>
          <span className="flex-1" />
          {user && !mine && <button type="button" onClick={() => setReporting(true)} aria-label="Report this recording" className={round}><Flag size={17} /></button>}
          {(mine || item.can_remove) && <button type="button" aria-label="Delete this recording" className={`${round} text-red-300`}
            onClick={() => (mine ? setConfirm({ title: 'Delete this recording?', description: 'Nobody will be able to replay it. This can’t be undone.', action: 'Delete', run: async () => { await api(`/api/recordings/${item.id}`, { method: 'DELETE' }); showSuccess('Recording deleted'); navigate('/spaces', { replace: true }); } }) : setRemoving(true))}><Trash2 size={17} /></button>}
          <button type="button" onClick={() => void share()} className="glass flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"><Share2 size={16} />Share</button>
        </div>

        <div className="lune-card mt-5 flex flex-col items-center px-5 py-8 text-center sm:px-8">
          <SpaceAvatar name={item.host_name} src={item.host_avatar} className="h-24 w-24 text-4xl" />
          <h1 className="mt-5 text-balance text-2xl font-bold leading-tight sm:text-3xl">{item.title}</h1>
          <p className="mt-2 flex items-center gap-1 text-white/60">Hosted by <Link to={`/profile/${encodeURIComponent(item.host_name)}`} className="font-medium text-white/85 hover:underline">@{item.host_name}</Link><VerifiedBadge username={item.host_name} /></p>
          <p className="mt-1 text-sm text-white/50">{format(new Date(item.started_at), 'd MMMM yyyy')}{item.topic && ` · ${item.topic}`}{item.plays > 1 && ` · ${item.plays.toLocaleString()} plays`}</p>

          <audio ref={sound} src={`/api/recordings/${item.id}/audio`} preload="none" onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); setLoading(false); }} onPlaying={() => setLoading(false)} onWaiting={() => setLoading(true)} onSeeked={() => setLoading(false)}
            onTimeUpdate={event => setAt(event.currentTarget.currentTime)} onEnded={() => { setPlaying(false); setAt(0); if (sound.current) sound.current.currentTime = 0; }} onError={() => { setLoading(false); setPlaying(false); showError('This phone or browser couldn’t play the recording.'); }} />
          <input type="range" min={0} max={Math.ceil(total)} step={1} value={Math.min(shown, total)} aria-label="Position" aria-valuetext={`${elapsed(shown * 1000)} of ${elapsed(item.duration_ms)}`} data-no-swipe
            onChange={event => setDragging(Number(event.target.value))} onPointerUp={() => { if (dragging !== null) { go(dragging); setDragging(null); } }} onKeyUp={() => { if (dragging !== null) { go(dragging); setDragging(null); } }}
            className="mt-8 h-8 w-full cursor-pointer accent-purple-500" />
          <p className="flex w-full justify-between text-xs tabular-nums text-white/55"><span>{elapsed(shown * 1000)}</span><span>{elapsed(item.duration_ms)}</span></p>

          <div className="mt-4 flex items-center justify-center gap-3">
            <button type="button" onClick={faster} aria-label={`Speed: ${rate} times`} className="h-11 w-14 rounded-full text-sm font-semibold tabular-nums text-white/75 hover:bg-white/10">{rate}×</button>
            <button type="button" onClick={() => skip(-15)} aria-label="Back 15 seconds" className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"><RotateCcw size={22} /></button>
            <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="glass-accent flex h-16 w-16 items-center justify-center rounded-full">{loading ? <Loader2 size={26} className="animate-spin" /> : playing ? <Pause size={26} className="fill-current" /> : <Play size={26} className="ml-0.5 fill-current" />}</button>
            <button type="button" onClick={() => skip(15)} aria-label="Forward 15 seconds" className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10"><RotateCw size={22} /></button>
            <span aria-hidden className="w-14" />
          </div>
          <p className="mt-7 text-xs text-white/50">Available until {format(new Date(item.until), 'd MMMM')}. Only speakers who agreed are heard.</p>
        </div>
      </div>
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
      {reporting && <ReportDialog target={{ type: 'profile', id: item.host_id, label: `@${item.host_name}’s recorded space` }} onClose={() => setReporting(false)} />}
      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Remove this recording?</DialogTitle><DialogDescription>It’s deleted for everyone. Your reason goes in the audit log.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); void api(`/api/admin/recordings/${item.id}/remove`, { method: 'POST', body: { reason: why.trim() } }).then(() => { showSuccess('Recording removed'); navigate('/spaces', { replace: true }); }, cause => showError(cause instanceof Error ? cause.message : 'It could not be removed.')); }}>
            <Input aria-label="Reason" autoFocus value={why} onChange={event => setWhy(event.target.value)} maxLength={500} placeholder="Reason" className="h-12 rounded-2xl" />
            <Button type="submit" disabled={!why.trim()} className="h-12 w-full rounded-full bg-red-500/80 text-snow hover:bg-red-500">Remove</Button>
          </form>
        </DialogContent>
      </Dialog>
    </Layout>
  );
};

export default SpaceReplay;
