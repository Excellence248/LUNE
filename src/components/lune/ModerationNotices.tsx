import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatDistanceToNowStrict } from 'date-fns';
import { Gavel, Loader2, ShieldAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { showError, showSuccess } from '@/utils/toast';

export interface Notice {
  id: string; action: 'remove_post' | 'remove_reply' | 'remove_story' | 'remove_message' | 'remove_article' | 'suspend'; reason: string; created_at: string; content: string;
  can_appeal: boolean; appeal_status: 'open' | 'overturned' | 'upheld' | null; decision_note: string | null; outcome: string | null; appealed_at: string | null;
}

const WHAT: Record<Notice['action'], string> = {
  remove_post: 'A post of yours was removed', remove_reply: 'A reply of yours was removed', remove_story: 'A story of yours was removed',
  remove_message: 'A message of yours was removed', remove_article: 'An article of yours was taken down', suspend: 'Your account was suspended',
};

/** What admins did to you, from the last 60 days. */
export const useModeration = () => {
  const { user } = useWallet();
  const [items, setItems] = useState<Notice[] | null>(null);
  const [available, setAvailable] = useState(true);
  const load = useCallback(async () => {
    try {
      const data = await api<{ available: boolean; items: Notice[] }>('/api/me/moderation');
      setAvailable(data.available);
      setItems(data.items);
    } catch { setItems(current => current ?? []); }
  }, []);
  useEffect(() => { if (user) void load(); else setItems(null); }, [user?.id, load]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, available, reload: load };
};

/** The dialog where you say why a decision was wrong. */
const AppealDialog = ({ notice, onClose, onDone }: { notice: Notice; onClose: () => void; onDone: () => void }) => {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = message.trim().length >= 10;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    try {
      await api('/api/me/appeals', { method: 'POST', body: { action_id: notice.id, message: message.trim() } });
      showSuccess('Appeal sent. An admin will take a look.');
      onDone();
      onClose();
    } catch (cause) { showError(cause instanceof Error ? cause.message : 'Your appeal could not be sent.'); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Appeal this decision</DialogTitle>
            <DialogDescription>{WHAT[notice.action]}. Reason given: “{notice.reason}”. Tell the admins why you think it was a mistake. You can appeal each decision once.</DialogDescription>
          </DialogHeader>
          <Textarea value={message} onChange={event => setMessage(event.target.value)} maxLength={1000} rows={5} placeholder="What should the admins know?" aria-label="Why this was a mistake" />
          <p className="text-right text-xs text-white/40">{message.trim().length}/1000 · at least 10 characters</p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ok || busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send appeal</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const StatusLine = ({ notice }: { notice: Notice }) => {
  if (notice.appeal_status === 'open') return <p className="text-xs text-amber-300">Appeal sent {notice.appealed_at ? `${formatDistanceToNowStrict(new Date(notice.appealed_at))} ago` : ''}. Waiting for an admin.</p>;
  if (notice.appeal_status === 'overturned') return <p className="text-xs text-emerald-300">Appeal accepted. {notice.outcome} {notice.decision_note && <span className="text-white/60">“{notice.decision_note}”</span>}</p>;
  if (notice.appeal_status === 'upheld') return <p className="text-xs text-red-300">Appeal reviewed: the decision stands. {notice.decision_note && <span className="text-white/60">“{notice.decision_note}”</span>}</p>;
  return <p className="text-xs text-white/40">The 30 days to appeal have passed.</p>;
};

/** Settings card: every recent decision about you, with an Appeal button while you still can. */
export const ModerationSection = () => {
  const { user } = useWallet();
  const { items, available, reload } = useModeration();
  const [appealing, setAppealing] = useState<Notice | null>(null);
  if (!user || !items || !items.length) return null;
  return (
    <section className="lune-card mb-6 p-5 sm:p-7">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white"><Gavel size={18} className="text-lune-300" />Moderation notices</h2>
      <p className="mt-1 text-sm text-white/50">When an admin removes something of yours or suspends your account, it shows here. If you think it was a mistake, you can appeal within 30 days.</p>
      <ul className="mt-5 space-y-3">
        {items.map(notice => (
          <li key={notice.id} className="rounded-2xl border border-white/[0.08] p-4">
            <p className="text-sm font-semibold text-white">{WHAT[notice.action]} <span className="font-normal text-white/40">· {formatDistanceToNowStrict(new Date(notice.created_at))} ago</span></p>
            <p className="mt-1 text-sm text-white/70">Reason: {notice.reason}</p>
            {notice.content && <p className="mt-2 rounded-xl bg-white/[0.04] p-3 text-sm text-white/60">{notice.content}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {notice.can_appeal && available ? <Button size="sm" variant="outline" className="rounded-full" onClick={() => setAppealing(notice)}>Appeal</Button> : available ? <StatusLine notice={notice} /> : <p className="text-xs text-white/40">Appeals open soon.</p>}
            </div>
          </li>
        ))}
      </ul>
      {appealing && <AppealDialog notice={appealing} onClose={() => setAppealing(null)} onDone={() => void reload()} />}
    </section>
  );
};

/** A bar at the top of Home while something of yours was removed in the last 14 days and you haven't appealed or closed it. */
export const ModerationBanner = () => {
  const { user } = useWallet();
  const { items } = useModeration();
  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('lune:moderation-closed') ?? '[]'); } catch { return []; } });
  if (!user || !items) return null;
  const fresh = items.find(notice => notice.can_appeal && !closed.includes(notice.id) && Date.now() - new Date(notice.created_at).getTime() < 14 * 86_400_000);
  if (!fresh) return null;
  const close = () => { const next = [...closed, fresh.id]; setClosed(next); try { localStorage.setItem('lune:moderation-closed', JSON.stringify(next.slice(-50))); } catch { /* ignore */ } };
  return (
    <div role="status" className="mx-4 mt-4 flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3 md:mx-6">
      <ShieldAlert size={18} className="mt-0.5 shrink-0 text-amber-300" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-amber-100">{WHAT[fresh.action]}.</p>
        <p className="text-amber-100/70">Reason: {fresh.reason}. If this was a mistake, you can appeal.</p>
        <Link to="/settings" className="mt-1 inline-block text-sm font-semibold text-amber-200 underline underline-offset-2">See details and appeal</Link>
      </div>
      <button type="button" onClick={close} aria-label="Dismiss" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-amber-100/70 hover:bg-white/10"><X size={15} /></button>
    </div>
  );
};
