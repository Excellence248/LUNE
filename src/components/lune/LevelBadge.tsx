import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { api } from '@/lib/api';

interface Level { available: boolean; points?: number; rank?: number | null; level?: { number: number; name: string } }

/** "Level 2 · Comet · 67 pts" on a profile, linking to the leaderboard (or your rewards, on your own profile). */
const LevelBadge = ({ username, own = false }: { username: string; own?: boolean }) => {
  const [data, setData] = useState<Level | null>(null);
  useEffect(() => {
    let active = true;
    api<Level>(`/api/profiles/${encodeURIComponent(username)}/level`).then(result => { if (active) setData(result); }).catch(() => undefined);
    return () => { active = false; };
  }, [username]);
  if (!data?.available || !data.level) return null;
  return (
    <Link to={own ? '/rewards' : '/leaderboard'} title={data.rank ? `#${data.rank} on the all-time leaderboard` : 'Moon points'}
      className="inline-flex items-center gap-1.5 rounded-full border border-lune-400/30 bg-lune-500/10 px-3 py-1 text-xs font-medium text-lune-100 transition-colors hover:bg-lune-500/20">
      <Sparkles size={13} className="text-lune-300" />
      Level {data.level.number} · {data.level.name} · {(data.points ?? 0).toLocaleString()} pts
      {data.rank && data.rank <= 100 && <span className="text-lune-300">· #{data.rank}</span>}
    </Link>
  );
};

export default LevelBadge;
