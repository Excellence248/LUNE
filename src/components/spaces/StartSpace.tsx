import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Loader2, Mic } from 'lucide-react';
import Segmented from '@/components/lune/Segmented';
import { localInputValue } from '@/components/lune/ScheduledPosts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { useFeatures } from '@/lib/features';
import { recordingType } from '@/lib/spaces/recorder';
import { SPACE_TOPICS } from '@/lib/spaces/format';
import { cn } from '@/lib/utils';
import { showSuccess } from '@/utils/toast';

/** Everything needed to open a space: what it is about, who may take part, and whether it starts now or later. */
const StartSpace = ({ canPlan, onClose, onPlanned }: { canPlan: boolean; onClose: () => void; onPlanned: () => void }) => {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState(() => localInputValue(new Date(Date.now() + 3600_000)));
  const [chat, setChat] = useState(true);
  const [requests, setRequests] = useState(true);
  const [record, setRecord] = useState(false);
  const { news } = useFeatures();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = title.trim();
    if (!name) { setError('Give your space a title first.'); return; }
    setError('');
    if (when === 'now') {
      if (!navigator.mediaDevices?.getUserMedia) { setError('This browser can’t use your microphone here.'); return; }
      navigate(`/spaces/${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`, { state: { host: true, title: name, topic, chat, requests, record } });
      return;
    }
    const start = new Date(at);
    if (!at || Number.isNaN(start.getTime())) { setError('Choose when it starts.'); return; }
    setBusy(true);
    try {
      await api('/api/spaces/scheduled', { method: 'POST', body: { title: name, topic, starts_at: start.toISOString() } });
      showSuccess('Your space is planned. Share it so people can set a reminder.');
      onPlanned();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'It could not be planned. Try again.');
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto p-5 sm:p-6">
        <SheetTitle>Start a space</SheetTitle>
        <SheetDescription className="mt-1">Talk live with anyone on Lune.</SheetDescription>
        <form onSubmit={event => void submit(event)} className="mt-5 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="space-title">What do you want to talk about?</Label>
            <Input id="space-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={80} placeholder="Give it a clear title" className="h-12 rounded-2xl px-4" />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Topic <span className="text-white/45">(optional)</span></legend>
            <div className="flex flex-wrap gap-2">
              {SPACE_TOPICS.map(item => (
                <button key={item} type="button" aria-pressed={topic === item} onClick={() => setTopic(topic === item ? null : item)}
                  className={cn('h-9 rounded-full border px-3.5 text-sm transition-colors', topic === item ? 'border-lune-400/60 bg-lune-500/25 text-white' : 'border-white/10 text-white/65 hover:bg-white/[0.06]')}>{item}</button>
              ))}
            </div>
          </fieldset>
          {canPlan && <Segmented label="When it starts" value={when} options={[['now', 'Right now'], ['later', 'Later']]} onChange={(next: 'now' | 'later') => setWhen(next)} />}
          {when === 'later' ? (
            <div className="space-y-2">
              <Label htmlFor="space-when">Starts at</Label>
              <input id="space-when" type="datetime-local" value={at} min={localInputValue(new Date(Date.now() + 5 * 60_000))} max={localInputValue(new Date(Date.now() + 30 * 86_400_000))} onChange={event => setAt(event.target.value)}
                className="h-12 w-full rounded-2xl border border-white/10 bg-background/60 px-4 text-white dark:[color-scheme:dark]" />
            </div>
          ) : (
            <div className="space-y-4">
              <label className="flex items-center justify-between gap-4">
                <span><span className="block text-sm font-medium">People can ask to speak</span><span className="block text-xs text-white/50">You choose who comes up. You can also invite anyone.</span></span>
                <Switch checked={requests} onCheckedChange={setRequests} aria-label="People can ask to speak" />
              </label>
              <label className="flex items-center justify-between gap-4">
                <span><span className="block text-sm font-medium">Live chat</span><span className="block text-xs text-white/50">Listeners can write while you talk.</span></span>
                <Switch checked={chat} onCheckedChange={setChat} aria-label="Live chat" />
              </label>
              {news && recordingType() && <label className="flex items-center justify-between gap-4">
                <span><span className="block text-sm font-medium">Record it</span><span className="block text-xs text-white/50">Anyone can replay it for 30 days. Everyone sees that it’s on, and speakers are asked first.</span></span>
                <Switch checked={record} onCheckedChange={setRecord} aria-label="Record it" />
              </label>}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <Button type="submit" disabled={busy} className="glass-accent h-12 w-full rounded-full text-base">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : when === 'now' ? <Mic className="mr-2 h-4 w-4" /> : <CalendarClock className="mr-2 h-4 w-4" />}{when === 'now' ? 'Go live' : 'Plan space'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
};

export default StartSpace;
