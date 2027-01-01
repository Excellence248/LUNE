import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { api } from '@/lib/api';
import { money, type ArticleStats as Stats } from '@/lib/article';

/** How one of your own articles is doing. Totals only: who read it stays private. */
const ArticleStats = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    api<Stats>(`/api/articles/${id}/stats`).then(data => { if (on) setStats(data); }, cause => { if (on) setError(cause instanceof Error ? cause.message : 'Stats could not be loaded.'); });
    return () => { on = false; };
  }, [id]);
  const most = Math.max(1, ...(stats?.days.map(day => day.readers) ?? []));
  const numbers: [string, string][] = stats ? [
    ['Readers', stats.readers.toLocaleString()], ['Read to the end', stats.readers ? `${Math.round((stats.finished / stats.readers) * 100)}%` : '–'],
    ['Likes', stats.likes.toLocaleString()], ['Saved', stats.saves.toLocaleString()],
    ...(stats.price || stats.sales ? [['Sold', stats.sales.toLocaleString()], ['You earned', money(stats.earned)]] as [string, string][] : []),
  ] : [];
  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto p-5 sm:p-6">
        <SheetTitle>How it’s doing</SheetTitle>
        <SheetDescription className="mt-1 truncate">{stats?.title ?? 'Your article'}</SheetDescription>
        {error && <p role="alert" className="mt-5 text-sm text-red-300">{error}</p>}
        {!stats && !error && <p role="status" className="mt-5 flex items-center gap-2 text-sm text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
        {stats && (
          <>
            <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {numbers.map(([label, value]) => <div key={label} className="flex flex-col-reverse rounded-2xl bg-white/[0.05] p-4"><dt className="mt-0.5 text-xs text-white/55">{label}</dt><dd className="font-display text-2xl font-bold tabular-nums">{value}</dd></div>)}
            </dl>
            <h3 className="mt-6 text-sm font-semibold">New readers, last 14 days</h3>
            <ol className="mt-3 flex h-28 items-end gap-1">
              {stats.days.map(day => (
                <li key={day.day} title={`${format(new Date(`${day.day}T12:00`), 'd MMM')}: ${day.readers}`} className="flex h-full flex-1 items-end">
                  <span className="sr-only">{format(new Date(`${day.day}T12:00`), 'd MMM')}: {day.readers}</span>
                  <span aria-hidden className={`w-full rounded-t-md ${day.readers ? 'bg-lune-400' : 'bg-white/10'}`} style={{ height: day.readers ? `${Math.max(8, (day.readers / most) * 100)}%` : 3 }} />
                </li>
              ))}
            </ol>
            <p aria-hidden className="mt-1.5 flex justify-between text-xs text-white/50"><span>{format(new Date(`${stats.days[0].day}T12:00`), 'd MMM')}</span><span>Today</span></p>
            <p className="mt-5 text-xs text-white/50">Each member counts once. Your own visits don’t count, and you can’t see who read it.</p>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default ArticleStats;
