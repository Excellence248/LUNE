import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Bookmark, Heart, Loader2, Newspaper } from 'lucide-react';
import { EmptyState } from '@/components/lune/Brand';
import { PostListSkeleton } from '@/components/lune/Skeletons';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { api } from '@/lib/api';
import { money, plainExcerpt, readingMinutes, type ArticlePage, type ArticleSummary } from '@/lib/article';
import { sized } from '@/lib/images';
import { displayNameOf } from '@/lib/names';

export type ArticleFeed = 'latest' | 'following' | 'saved' | 'mine';

const Card = ({ article, mine, lead }: { article: ArticleSummary; mine: boolean; lead: boolean }) => {
  const draft = !article.published_at;
  const text = article.subtitle || plainExcerpt(article.excerpt ?? '');
  return (
    <li>
      <Link to={mine && draft ? `/articles/${article.id}/edit` : `/articles/${article.id}`}
        className={`group block overflow-hidden rounded-3xl border border-white/10 glass-soft transition-colors hover:border-lune-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lune-400 ${lead ? '' : 'sm:flex'}`}>
        {article.cover_url && <img src={sized(article.cover_url, lead ? 1280 : 640)} alt="" loading="lazy" className={lead ? 'aspect-[2/1] w-full object-cover' : 'aspect-[2/1] w-full object-cover sm:aspect-auto sm:w-56 sm:shrink-0'} />}
        <div className="min-w-0 flex-1 p-5">
          {mine ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-white/55">
              <span className={`rounded-full px-2.5 py-0.5 font-semibold ${article.removed_at ? 'bg-red-500/15 text-red-200' : draft ? 'bg-white/10 text-white/75' : 'bg-emerald-500/15 text-emerald-200'}`}>{article.removed_at ? 'Taken down by an admin' : draft ? 'Draft' : 'Published'}</span>
              Changed {format(new Date(article.updated_at), 'd MMM yyyy')}
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm text-white/75">
              <Avatar className="h-6 w-6"><AvatarImage src={sized(article.author.avatar_url ?? undefined, 64)} alt="" /><AvatarFallback>{displayNameOf(article.author).slice(0, 1).toUpperCase()}</AvatarFallback></Avatar>
              <span className="truncate font-medium">{displayNameOf(article.author)}</span><VerifiedBadge username={article.author.username} />
            </p>
          )}
          <h3 className={`mt-2.5 line-clamp-3 break-words font-display font-bold leading-snug text-white transition-colors group-hover:text-lune-200 ${lead ? 'text-2xl' : 'text-lg'}`}>{article.title || 'Untitled'}</h3>
          {text && <p className="mt-1.5 line-clamp-2 break-words text-[15px] leading-relaxed text-white/60">{text}</p>}
          <p className="mt-3.5 flex items-center gap-2 text-xs text-white/50">
            {article.published_at && <><time dateTime={article.published_at}>{format(new Date(article.published_at), 'd MMM yyyy')}</time><span aria-hidden>·</span></>}
            {readingMinutes(article.words)} min read
            {!!article.price && <span className={`rounded-full px-2 py-0.5 font-semibold ${article.bought ? 'bg-emerald-500/15 text-emerald-200' : 'bg-amber-400/15 text-amber-200'}`}>{article.bought ? 'Bought' : money(article.price)}</span>}
            {article.likes > 0 && <><span aria-hidden>·</span><span className="inline-flex items-center gap-1" aria-label={`${article.likes} likes`}><Heart size={12} className={article.liked ? 'fill-current text-pink-400' : ''} />{article.likes}</span></>}
            {article.saved && !mine && <Bookmark size={13} className="ml-auto fill-current text-lune-300" aria-label="On your reading list" />}
          </p>
        </div>
      </Link>
    </li>
  );
};

/** Article cards: everyone's newest, people you follow, your own (with drafts), or one member's. */
const ArticleList = ({ feed, author, empty, onLoaded }: { feed: ArticleFeed; author?: string; empty: ReactNode; onLoaded?: (page: ArticlePage) => void }) => {
  const [page, setPage] = useState<ArticlePage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = useRef(0);
  const turn = useRef(0);
  const told = useRef(onLoaded);
  told.current = onLoaded;

  const load = useCallback(async (fresh: boolean) => {
    const mine = ++turn.current;
    if (fresh) { next.current = 0; setPage(null); }
    setError('');
    setBusy(true);
    try {
      const data = await api<ArticlePage>(`/api/articles?feed=${feed}&page=${next.current}${author ? `&author=${encodeURIComponent(author)}` : ''}`);
      if (mine !== turn.current) return;
      next.current += 1;
      setPage(previous => (fresh || !previous ? data : { ...data, items: [...previous.items, ...data.items.filter(item => !previous.items.some(old => old.id === item.id))] }));
      told.current?.(data);
    } catch (cause) {
      if (mine === turn.current) setError(cause instanceof Error ? cause.message : 'Articles could not be loaded.');
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [feed, author]);
  useEffect(() => { void load(true); return () => { turn.current += 1; }; }, [load]);

  if (error && !page) return <div role="alert" className="rounded-2xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-200">{error} <button type="button" onClick={() => void load(true)} className="ml-1 font-semibold underline">Try again</button></div>;
  if (!page) return <PostListSkeleton count={2} label="Loading articles" />;
  if (!page.available) return <EmptyState icon={Newspaper} title="Articles are almost here">They’ll show up once the site’s owner finishes setting them up.</EmptyState>;
  if (!page.items.length) return <>{empty}</>;
  return (
    <>
      <ul className="space-y-4">{page.items.map((article, index) => <Card key={article.id} article={article} mine={feed === 'mine'} lead={index === 0 && feed === 'latest' && !author && !!article.cover_url} />)}</ul>
      {error && <p role="alert" className="mt-4 text-center text-sm text-red-200">{error}</p>}
      {page.hasMore && <div className="mt-6 text-center"><button type="button" disabled={busy} onClick={() => void load(false)} className="glass inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold">{busy && <Loader2 size={16} className="animate-spin" />}Show more</button></div>}
    </>
  );
};

export default ArticleList;
