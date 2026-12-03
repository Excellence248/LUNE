import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, ChevronDown, X } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';

/** A Date as the value a datetime-local input wants (local time, minutes). */
export const localInputValue = (date: Date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

interface Scheduled { id: string; publish_at: string; failed_reason: string | null; preview: string; parts: number }

/** Your scheduled posts, under the composer: when each goes out, and a button to cancel it. */
const ScheduledPosts = ({ version }: { version: number }) => {
  const [items, setItems] = useState<Scheduled[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api<{ items: Scheduled[] }>('/api/posts/scheduled').then(data => setItems(data.items)).catch(() => undefined);
  }, []);
  useEffect(() => { load(); }, [load, version]);
  // While any are waiting, look again each minute so published ones drop off the list.
  useEffect(() => {
    if (!items.length) return;
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [items.length, load]);

  if (!items.length) return null;
  const failed = items.filter(item => item.failed_reason).length;

  const cancel = async (id: string) => {
    try {
      await api(`/api/posts/scheduled/${id}`, { method: 'DELETE' });
      setItems(previous => previous.filter(item => item.id !== id));
      showSuccess('Scheduled post cancelled');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'It could not be cancelled.');
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-white/65 hover:text-white">
        <CalendarClock size={14} className="text-lune-300" aria-hidden />
        {items.length} scheduled {items.length === 1 ? 'post' : 'posts'}
        {failed > 0 && <span className="flex items-center gap-1 text-amber-300"><AlertTriangle size={12} />{failed} couldn’t go out</span>}
        <ChevronDown size={14} className={cn('ml-auto transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {items.map(item => (
            <li key={item.id} className="flex items-start gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-lune-200">{new Date(item.publish_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}{item.parts > 1 && <span className="font-normal text-white/45"> · thread of {item.parts}</span>}</p>
                <p className="truncate text-sm text-white/70">{item.preview || '📷 Picture post'}</p>
                {item.failed_reason && <p role="alert" className="mt-0.5 text-xs text-amber-300">Not published: {item.failed_reason}</p>}
              </div>
              <button type="button" onClick={() => void cancel(item.id)} aria-label="Cancel this scheduled post" title="Cancel" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-red-300"><X size={15} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default ScheduledPosts;
