import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Hash, TrendingUp } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

interface Tag { tag: string; posts: number; people: number }

/** "Trending this week": the most-used hashtags of the last 7 days. Each one opens a search for it. */
const TrendingTags = ({ className }: { className?: string }) => {
  const [tags, setTags] = useState<Tag[] | null>(null);
  useEffect(() => {
    let active = true;
    api<{ items: Tag[] }>('/api/trending').then(data => { if (active) setTags(data.items); }).catch(() => { if (active) setTags([]); });
    return () => { active = false; };
  }, []);
  if (tags && !tags.length) return null;
  return (
    <section className={cn('lune-card p-5', className)} aria-label="Trending hashtags">
      <h2 className="mb-3 flex items-center gap-2 font-display font-bold"><TrendingUp size={17} className="text-lune-300" />Trending this week</h2>
      {!tags ? (
        <div className="space-y-2.5">{[0, 1, 2, 3].map(index => <div key={index} className="h-9 animate-pulse rounded-xl bg-white/[0.05]" />)}</div>
      ) : (
        <ol className="-mx-2">
          {tags.map((tag, index) => (
            <li key={tag.tag}>
              <Link to={`/search?q=${encodeURIComponent(`#${tag.tag}`)}`} className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-white/[0.04]">
                <span className="w-4 text-xs tabular-nums text-white/35">{index + 1}</span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-lune-500/10 text-lune-300"><Hash size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">#{tag.tag}</span>
                  <span className="block text-[11px] text-white/40">{tag.posts} {tag.posts === 1 ? 'post' : 'posts'} · {tag.people} {tag.people === 1 ? 'person' : 'people'}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

export default TrendingTags;
