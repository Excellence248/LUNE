import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { showError } from '@/utils/toast';
import { api, type Page } from './api';

interface AppError {
  fingerprint: string; source: 'browser' | 'server'; message: string; stack: string; place: string; device: string; count: number;
  first_seen: string; last_seen: string; fixed_at: string | null;
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** What broke in the app, reported by itself. One line per kind of error; never says who it happened to. */
const Errors = () => {
  const [status, setStatus] = useState<'open' | 'fixed'>('open');
  const [data, setData] = useState<(Page<AppError> & { available: boolean }) | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    try { setData(await api(`/api/admin/errors?status=${status}&page=${page}`)); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load errors.'); }
  }, [status, page]);
  useEffect(() => { setData(null); void load(); }, [load]);

  const mark = async (item: AppError) => {
    try { await api('/api/admin/errors', { method: 'POST', body: { fingerprint: item.fingerprint, fixed: !item.fixed_at } }); await load(); }
    catch (cause) { showError(cause instanceof Error ? cause.message : 'That could not be saved.'); }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Errors</h2>
          <p className="text-sm text-muted-foreground">What broke in the app, newest first. Fixed ones come back if they happen again.</p>
        </div>
        <div role="tablist" aria-label="Error status" className="flex rounded-full border border-border p-0.5 text-xs">
          {(['open', 'fixed'] as const).map(value => (
            <button key={value} type="button" role="tab" aria-selected={status === value} onClick={() => { setStatus(value); setPage(0); }} className={`rounded-full px-3 py-1 capitalize ${status === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{value}</button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="p-4 text-sm text-red-300">{error}</p>}
      {!data && !error && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
      {data && !data.available && <p className="p-4 text-sm text-muted-foreground">Error reports aren’t set up yet.</p>}
      {data?.available && !data.items.length && <p className="p-4 text-sm text-muted-foreground">{status === 'open' ? 'Nothing is broken that we know of.' : 'Nothing marked as fixed yet.'}</p>}
      <ul className="divide-y divide-border">
        {data?.items.map(item => (
          <li key={item.fingerprint} className="p-4">
            <div className="flex items-start gap-3">
              <button type="button" aria-expanded={open === item.fingerprint} onClick={() => setOpen(open === item.fingerprint ? null : item.fingerprint)} className="flex min-w-0 flex-1 items-start gap-2 text-left">
                <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open === item.fingerprint ? '' : '-rotate-90'}`} />
                <span className="min-w-0">
                  <span className="block break-words text-sm font-medium">{item.message}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{item.count.toLocaleString()} {item.count === 1 ? 'time' : 'times'} · {item.source === 'server' ? 'Server' : item.device || 'Browser'}{item.place && ` · ${item.place}`} · last {when(item.last_seen)}</span>
                </span>
              </button>
              <Button size="sm" variant="outline" onClick={() => void mark(item)}>{item.fixed_at ? <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}{item.fixed_at ? 'Reopen' : 'Fixed'}</Button>
            </div>
            {open === item.fingerprint && <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-background/60 p-3 text-xs text-muted-foreground">{item.stack || 'No more detail was sent.'}{`\n\nFirst seen ${when(item.first_seen)}`}</pre>}
          </li>
        ))}
      </ul>
      {data && (page > 0 || data.hasMore) && <div className="flex justify-between border-t border-border p-3"><Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button><Button size="sm" variant="outline" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Older</Button></div>}
    </section>
  );
};

export default Errors;
