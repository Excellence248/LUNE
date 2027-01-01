import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { elapsed } from '@/lib/spaces/format';

/** A red "Live" mark with how long the space has been running. */
const LiveBadge = ({ since, className }: { since?: number; className?: string }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return (
    <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 text-xs font-semibold text-red-300', className)}>
      <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400 motion-reduce:animate-none" />Live
      {!!since && <span className="font-medium tabular-nums opacity-80" aria-hidden>{elapsed(now - since)}</span>}
    </span>
  );
};

export default LiveBadge;
