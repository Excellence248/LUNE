import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { format, isThisYear } from 'date-fns';
import { Play } from 'lucide-react';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import SpaceAvatar from '@/components/spaces/SpaceAvatar';
import { api } from '@/lib/api';
import { elapsed, type SpaceReplay } from '@/lib/spaces/format';

/** Recorded spaces to listen to now. Nothing at all while there are none. */
const Replays = () => {
  const [items, setItems] = useState<SpaceReplay[]>([]);
  useEffect(() => { let on = true; api<{ items: SpaceReplay[] }>('/api/recordings').then(data => { if (on) setItems(data.items); }, () => undefined); return () => { on = false; }; }, []);
  if (!items.length) return null;
  return (
    <section aria-labelledby="replays" className="mt-10">
      <h2 id="replays" className="mb-4 font-display text-xl font-semibold">Listen again</h2>
      <ul className="lune-card divide-y divide-white/[0.07] overflow-hidden">
        {items.map(item => {
          const day = new Date(item.started_at);
          return (
            <li key={item.id}>
              <Link to={`/spaces/replay/${item.id}`} className="flex items-center gap-4 p-4 transition-colors hover:bg-white/[0.04] sm:p-5">
                <SpaceAvatar name={item.host_name} src={item.host_avatar} className="h-12 w-12 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white">{item.title}</span>
                  <span className="flex items-center gap-1 text-sm text-white/50"><span className="truncate">@{item.host_name}</span><VerifiedBadge username={item.host_name} /><span className="shrink-0">· {format(day, isThisYear(day) ? 'd MMM' : 'd MMM yyyy')}</span></span>
                </span>
                <span className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.07] px-3 text-sm font-medium tabular-nums"><Play size={13} className="fill-current" aria-hidden />{elapsed(item.duration_ms)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default Replays;
