import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { showError, showSuccess } from '@/utils/toast';
import { copyText } from '@/lib/clipboard';
import { api } from './api';

interface Creator { id: string; username: string; display_name: string; wallet_address: string | null; earned: number; fee: number; paid_out: number; owed: number; subscribers: number }

const money = (value: number) => `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The dialog for recording that you sent a creator some of what they are owed. */
const PayDialog = ({ creator, onClose, onDone }: { creator: Creator; onClose: () => void; onDone: () => void }) => {
  const [amount, setAmount] = useState(creator.owed.toFixed(2));
  const [signature, setSignature] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const value = Number(amount);
  // A positive amount in whole cents, no more than they are owed.
  const cents = Math.round(value * 100);
  const ok = Number.isFinite(value) && value > 0 && Math.abs(cents - value * 100) < 1e-9 && cents <= Math.round(creator.owed * 100);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    try {
      await api(`/api/admin/payouts/${creator.id}`, { method: 'POST', body: { amount: value, signature: signature.trim(), reason: note.trim() || 'Subscription payout' } });
      showSuccess(`Recorded ${money(value)} paid to @${creator.username}`);
      onDone();
      onClose();
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : 'That could not be recorded.');
    } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Record a payout to @{creator.username}</DialogTitle>
            <DialogDescription>Send the USDC from your treasury wallet first, then record it here. They are owed {money(creator.owed)}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2"><Label htmlFor="payout-amount">Amount sent (USDC)</Label><Input id="payout-amount" inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value.replace(/[^0-9.]/g, ''))} /></div>
          <div className="space-y-2"><Label htmlFor="payout-sig">Transaction signature <span className="text-muted-foreground">(optional, shown to them as a receipt)</span></Label><Input id="payout-sig" value={signature} onChange={event => setSignature(event.target.value)} placeholder="Paste it from your wallet or Solscan" /></div>
          <div className="space-y-2"><Label htmlFor="payout-note">Note <span className="text-muted-foreground">(optional)</span></Label><Input id="payout-note" maxLength={300} value={note} onChange={event => setNote(event.target.value)} placeholder="e.g. December payout" /></div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !ok}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Record payout</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** Creators who earn from subscriptions: what they are owed and a place to record each payout you send. */
const Payouts = () => {
  const [items, setItems] = useState<Creator[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<Creator | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ available: boolean; items: Creator[] }>('/api/admin/payouts');
      setAvailable(data.available);
      setItems(data.items);
      setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load payouts.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const totalOwed = (items ?? []).reduce((sum, creator) => sum + creator.owed, 0);
  const copy = async (text: string) => { if (await copyText(text)) showSuccess('Wallet address copied'); else showError('Could not copy.'); };

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Creator payouts</h2>
          <p className="text-sm text-muted-foreground">Subscribers pay into the treasury wallet. After Lune’s fee, the rest is owed to the creator and paid out by hand.</p>
        </div>
        {items && items.length > 0 && <p className="text-sm">Total owed: <span className="font-semibold">{money(totalOwed)}</span></p>}
      </div>
      {error && <p role="alert" className="p-4 text-sm text-red-300">{error}</p>}
      {!items && !error && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
      {items && !available && <p className="p-4 text-sm text-muted-foreground">Subscriptions aren’t set up yet.</p>}
      {items && available && !items.length && <p className="p-4 text-sm text-muted-foreground">No subscription payments yet.</p>}
      <ul className="divide-y divide-border">
        {items?.map(creator => (
          <li key={creator.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">{creator.display_name || creator.username} <span className="text-muted-foreground">@{creator.username}</span></p>
              <p className="text-xs text-muted-foreground">Earned {money(creator.earned)} · Lune’s fee {money(creator.fee)} · paid out {money(creator.paid_out)} · {creator.subscribers} subscribers now</p>
              {creator.wallet_address
                ? <button type="button" onClick={() => void copy(creator.wallet_address as string)} className="inline-flex items-center gap-1.5 break-all text-left font-mono text-xs text-muted-foreground hover:text-foreground"><Copy className="h-3 w-3 shrink-0" />{creator.wallet_address}</button>
                : <p className="text-xs text-amber-300">No wallet linked: ask them to link one on the Wallet page.</p>}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="font-display text-lg font-semibold tabular-nums">{money(creator.owed)} <span className="text-xs font-normal text-muted-foreground">owed</span></span>
              <Button size="sm" disabled={creator.owed <= 0} onClick={() => setPaying(creator)}>Record payout</Button>
            </div>
          </li>
        ))}
      </ul>
      {paying && <PayDialog creator={paying} onClose={() => setPaying(null)} onDone={() => void load()} />}
    </section>
  );
};

export default Payouts;
