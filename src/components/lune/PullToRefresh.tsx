import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { gesture } from '@/lib/gestures';

const TRIGGER = 72;
const MAX = 110;

/**
 * Pull down at the top of the page to refresh, like on phone apps. Touch screens only; it does nothing
 * with a mouse. Drop it into a page and give it what to do on refresh.
 */
const PullToRefresh = ({ onRefresh }: { onRefresh: () => Promise<unknown> | void }) => {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<{ y: number; x: number } | null>(null);
  const live = useRef(0);
  const busy = useRef(false);
  const handler = useRef(onRefresh);
  handler.current = onRefresh;

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const begin = (event: TouchEvent) => {
      // Only from the very top of the page, and not from inside something that scrolls on its own.
      const target = event.target as HTMLElement | null;
      if (busy.current || window.scrollY > 0 || target?.closest('[data-no-pull], [role=dialog], textarea, input')) { start.current = null; return; }
      start.current = { y: event.touches[0].clientY, x: event.touches[0].clientX };
    };
    const move = (event: TouchEvent) => {
      if (!start.current) return;
      const dy = event.touches[0].clientY - start.current.y;
      const dx = Math.abs(event.touches[0].clientX - start.current.x);
      if (dy <= 0 || dx > dy || window.scrollY > 0) { if (live.current) { live.current = 0; setPull(0); } return; }
      // Resistance: the further you pull, the slower it follows.
      live.current = Math.min(MAX, dy * 0.5);
      setPull(live.current);
    };
    const end = async () => {
      if (!start.current) return;
      start.current = null;
      const reached = live.current >= gesture(TRIGGER);
      live.current = 0;
      if (!reached) { setPull(0); return; }
      busy.current = true;
      setRefreshing(true);
      setPull(gesture(TRIGGER) * 0.75);
      navigator.vibrate?.(10);
      try { await handler.current(); } catch { /* the page shows its own error */ }
      finally { busy.current = false; setRefreshing(false); setPull(0); }
    };
    window.addEventListener('touchstart', begin, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', begin);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, []);

  if (!pull && !refreshing) return null;
  const ready = pull >= gesture(TRIGGER) || refreshing;
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center" style={{ transform: `translateY(${Math.max(8, pull)}px)`, transition: start.current ? 'none' : 'transform 0.25s ease-out' }}>
      <span className={cn('flex h-10 w-10 items-center justify-center rounded-full border shadow-lg backdrop-blur-xl transition-colors', ready ? 'border-lune-300/60 bg-lune-500/80 text-white' : 'border-white/15 bg-popover/90 text-white/70')}>
        <RefreshCw size={18} className={cn(refreshing && 'animate-spin')} style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }} />
        <span className="sr-only">{refreshing ? 'Refreshing' : ready ? 'Release to refresh' : 'Pull to refresh'}</span>
      </span>
    </div>
  );
};

export default PullToRefresh;
