import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { showError, showSuccess } from '@/utils/toast';
import { api } from './api';

interface Appeal {
  id: string; status: 'open' | 'overturned' | 'upheld'; message: string; created_at: string; decided_at: string | null; decision_note: string | null; outcome: string | null;
  member_username: string; action: string; original_reason: string; decided_on: string; content: string; image_url: string | null; admin_username: string | null;
}

const WHAT: Record<string, string> = { remove_post: 'a post', remove_reply: 'a reply', remove_story: 'a story', remove_message: 'a chat message', remove_article: 'an article', suspend: 'a suspension' };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The decision dialog: uphold or overturn, with the note the member will see. */
const Decide = ({ appeal, overturn, onClose, onDone }: { appeal: Appeal; overturn: boolean; onClose: () => void; onDone: () => void }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!note.trim() || busy) return;
    setBusy(true);
    try {
      const result = await api<{ outcome: string | null }>(`/api/admin/appeals/${appeal.id}`, { method: 'POST', body: { overturn, reason: note.trim() } });
      showSuccess(overturn ? (result.outcome ?? 'Appeal accepted.') : 'The decision stands.');
      onDone();
      onClose();
    } catch (cause) { showError(cause instanceof Error ? cause.message : 'That could not be saved.'); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{overturn ? 'Overturn the decision' : 'Uphold the decision'} for @{appeal.member_username}</DialogTitle>
            <DialogDescription>{overturn ? 'A removed post or reply is put back, and a suspension is lifted. A story or message can’t be restored.' : 'The removal or suspension stays.'} Your note is shown to the member.</DialogDescription>
          </DialogHeader>
          <Textarea value={note} onChange={event => setNote(event.target.value)} maxLength={500} rows={3} placeholder="A short note for the member" aria-label="Note for the member" />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" variant={overturn ? 'default' : 'destructive'} disabled={busy || !note.trim()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{overturn ? 'Overturn' : 'Uphold'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** Members contesting a removal or suspension: read both sides, then uphold or overturn. */
const Appeals = () => {
  const [status, setStatus] = useState<'open' | 'overturned' | 'upheld'>('open');
  const [items, setItems] = useState<Appeal[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState<{ appeal: Appeal; overturn: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ available: boolean; items: Appeal[] }>(`/api/admin/appeals?status=${status}`);
      setAvailable(data.available);
      setItems(data.items);
      setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load appeals.'); }
  }, [status]);
  useEffect(() => { setItems(null); void load(); }, [load]);

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Appeals</h2>
          <p className="text-sm text-muted-foreground">Members contesting a removal or suspension. Each can be decided once.</p>
        </div>
        <div role="tablist" aria-label="Appeal status" className="flex rounded-full border border-border p-0.5 text-xs">
          {(['open', 'overturned', 'upheld'] as const).map(value => (
            <button key={value} type="button" role="tab" aria-selected={status === value} onClick={() => setStatus(value)} className={`rounded-full px-3 py-1 capitalize ${status === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{value}</button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="p-4 text-sm text-red-300">{error}</p>}
      {!items && !error && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
      {items && !available && <p className="p-4 text-sm text-muted-foreground">Appeals aren’t set up yet.</p>}
      {items && available && !items.length && <p className="p-4 text-sm text-muted-foreground">{status === 'open' ? 'No open appeals.' : `No ${status} appeals yet.`}</p>}
      <ul className="divide-y divide-border">
        {items?.map(appeal => (
          <li key={appeal.id} className="space-y-3 p-4">
            <p className="text-sm font-medium">@{appeal.member_username} appeals {WHAT[appeal.action] ?? 'a decision'} <span className="font-normal text-muted-foreground">· sent {when(appeal.created_at)}</span></p>
            <div className="rounded-xl bg-muted/50 p-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Original decision · {when(appeal.decided_on)}</p>
              <p className="mt-1">Reason: {appeal.original_reason}</p>
              {appeal.content && <p className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">{appeal.content}</p>}
            </div>
            <div className="rounded-xl border border-border p-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Their appeal</p>
              <p className="mt-1 whitespace-pre-wrap break-words">{appeal.message}</p>
            </div>
            {appeal.status === 'open' ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setDeciding({ appeal, overturn: true })}>Overturn</Button>
                <Button size="sm" variant="outline" onClick={() => setDeciding({ appeal, overturn: false })}>Uphold</Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{appeal.status === 'overturned' ? 'Overturned' : 'Upheld'} by @{appeal.admin_username ?? 'an admin'}{appeal.decided_at ? ` · ${when(appeal.decided_at)}` : ''}{appeal.outcome ? ` · ${appeal.outcome}` : ''}{appeal.decision_note ? ` · “${appeal.decision_note}”` : ''}</p>
            )}
          </li>
        ))}
      </ul>
      {deciding && <Decide appeal={deciding.appeal} overturn={deciding.overturn} onClose={() => setDeciding(null)} onDone={() => void load()} />}
    </section>
  );
};

export default Appeals;
