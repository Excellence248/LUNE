import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import { ArrowLeft, BarChart3, Bookmark, EyeOff, Flag, Heart, MoreHorizontal, Newspaper, Pencil, Share2, Trash2 } from 'lucide-react';
import ArticleBody from '@/components/articles/ArticleBody';
import ArticleStats from '@/components/articles/ArticleStats';
import BuyArticle from '@/components/articles/BuyArticle';
import { EmptyState } from '@/components/lune/Brand';
import ConfirmDialog, { type Confirm } from '@/components/lune/ConfirmDialog';
import Layout from '@/components/lune/Layout';
import ReportDialog from '@/components/lune/ReportDialog';
import { PostListSkeleton } from '@/components/lune/Skeletons';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useSocial } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { ApiError, api } from '@/lib/api';
import { articleLink, money, readingMinutes, type Article } from '@/lib/article';
import { useFeatures } from '@/lib/features';
import { copyText, shareLink } from '@/lib/clipboard';
import { sized } from '@/lib/images';
import { displayNameOf } from '@/lib/names';
import { showError, showSuccess } from '@/utils/toast';

const ArticleView = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useWallet();
  const { isFollowing, followUser } = useSocial();
  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState<{ gone: boolean; text: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [liking, setLiking] = useState(false);
  const [following, setFollowing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [stats, setStats] = useState(false);
  const { news } = useFeatures();
  const end = useRef<HTMLDivElement>(null);

  // Counts one reader for the writer's totals: once after a few seconds here, and again on reaching the end.
  const counts = news && !!user && !!article?.published_at && !article.locked && article.user_id !== user.id;
  useEffect(() => {
    if (!counts || !article) return;
    const tell = (finished: boolean) => void api(`/api/articles/${article.id}/read`, { method: 'POST', body: { finished } }).catch(() => undefined);
    const opened = Date.now();
    const timer = setTimeout(() => tell(false), 4000);
    // Flying past to the end isn't reading it: a tenth of the usual time at least.
    const needed = Math.min(60_000, Math.max(5000, article.words / 220 * 6000));
    let later: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(later);
      if (entry.isIntersecting) later = setTimeout(() => { observer.disconnect(); tell(true); }, Math.max(0, needed - (Date.now() - opened)));
    });
    if (end.current) observer.observe(end.current);
    return () => { clearTimeout(timer); clearTimeout(later); observer.disconnect(); };
  }, [counts, article?.id]);

  useEffect(() => {
    let active = true;
    setArticle(null);
    setError(null);
    api<Article>(`/api/articles/${encodeURIComponent(id)}`)
      .then(data => { if (active) { setArticle(data); document.title = `${data.title || 'Untitled'} · Lune`; } })
      .catch(cause => { if (active) setError({ gone: cause instanceof ApiError && cause.status === 404, text: cause instanceof Error ? cause.message : 'This article could not be loaded.' }); });
    return () => { active = false; };
  }, [id, user?.id, retry]);

  if (error) {
    return (
      <Layout><div className="lune-card mx-auto mt-6 max-w-lg"><EmptyState icon={Newspaper} title={error.gone ? 'Article not found' : 'Couldn’t load this article'}>
        {error.text} {error.gone ? <Link to="/articles" className="text-lune-300 hover:underline">Browse articles</Link> : <button type="button" onClick={() => setRetry(value => value + 1)} className="text-lune-300 hover:underline">Try again</button>}
      </EmptyState></div></Layout>
    );
  }
  if (!article) return <Layout><div className="mx-auto max-w-2xl"><PostListSkeleton count={2} label="Loading the article" /></div></Layout>;

  const mine = user?.id === article.user_id;
  const name = displayNameOf(article.author);

  const like = async () => {
    if (!user) { navigate('/signin'); return; }
    if (liking) return;
    const before = { liked: article.liked, likes: article.likes };
    setLiking(true);
    setArticle({ ...article, liked: !before.liked, likes: before.likes + (before.liked ? -1 : 1) });
    try {
      const after = await api<{ liked: boolean; likes: number }>(`/api/articles/${article.id}/like`, { method: 'POST', body: { liked: !before.liked } });
      setArticle(current => current && { ...current, ...after });
    } catch (cause) {
      setArticle(current => current && { ...current, ...before });
      showError(cause instanceof Error ? cause.message : 'That didn’t work. Try again.');
    } finally { setLiking(false); }
  };
  const save = async () => {
    if (!user) { navigate('/signin'); return; }
    const saved = !article.saved;
    setArticle(current => current && { ...current, saved });
    try { await api(`/api/articles/${article.id}/save`, { method: 'POST', body: { saved } }); showSuccess(saved ? 'On your reading list' : 'Off your reading list'); }
    catch (cause) { setArticle(current => current && { ...current, saved: !saved }); showError(cause instanceof Error ? cause.message : 'That could not be saved.'); }
  };
  const share = async () => {
    const link = articleLink(article.id);
    if (await shareLink(article.title, link)) return;
    if (await copyText(link)) showSuccess('Link copied'); else showError('The link could not be copied.');
  };
  const follow = async () => {
    setFollowing(true);
    try { await followUser(article.user_id); } catch { showError('Could not follow this writer. Try again.'); } finally { setFollowing(false); }
  };

  return (
    <Layout>
      <article className="mx-auto max-w-2xl pb-8">
        <Link to="/articles" className="glass mb-6 inline-flex h-11 items-center gap-2 rounded-full pl-3.5 pr-5 text-sm font-medium"><ArrowLeft size={17} />Articles</Link>
        {mine && (article.removed_at || !article.published_at) && (
          <p className={`mb-6 rounded-2xl border px-4 py-3 text-sm ${article.removed_at ? 'border-red-400/25 bg-red-400/10 text-red-200' : 'border-white/10 bg-white/[0.05] text-white/75'}`}>
            {article.removed_at ? <>An admin took this article down. Only you can see it. You can appeal in <Link to="/settings" className="underline">Settings</Link>.</> : 'This is a draft. Only you can see it.'}
          </p>
        )}
        <h1 className="selectable break-words font-display text-[2rem] font-bold leading-[1.15] sm:text-5xl sm:leading-[1.1]">{article.title || 'Untitled'}</h1>
        {article.subtitle && <p className="selectable mt-4 break-words text-lg leading-relaxed text-white/65 sm:text-xl">{article.subtitle}</p>}
        <div className="mt-6 flex items-center gap-3">
          <Link to={`/profile/${encodeURIComponent(article.author.username)}`} className="flex min-w-0 items-center gap-3">
            <Avatar className="h-11 w-11"><AvatarImage src={sized(article.author.avatar_url ?? undefined, 128)} alt="" /><AvatarFallback>{name.slice(0, 1).toUpperCase()}</AvatarFallback></Avatar>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 font-semibold"><span className="truncate">{name}</span><VerifiedBadge username={article.author.username} /></span>
              <span className="block text-sm text-white/55">{article.published_at && <>{format(new Date(article.published_at), 'd MMM yyyy')} · </>}{readingMinutes(article.words)} min read{article.edited_at && ' · edited'}{!!article.price && ` · ${article.bought ? 'bought' : money(article.price)}`}</span>
            </span>
          </Link>
          {user && !mine && !isFollowing(article.user_id) && <button type="button" disabled={following} onClick={() => void follow()} className="ml-auto h-9 shrink-0 rounded-full border border-lune-400/40 bg-lune-500/10 px-4 text-sm font-semibold text-lune-200 hover:bg-lune-500/20 disabled:opacity-50">Follow</button>}
          {mine && !article.removed_at && <Link to={`/articles/${article.id}/edit`} className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-4 text-sm font-semibold hover:bg-white/10"><Pencil size={14} />Edit</Link>}
        </div>
        {article.cover_url && <img src={sized(article.cover_url, 1280)} alt="" className="mt-7 max-h-[70vh] w-full rounded-3xl border border-white/10 object-cover" />}
        <div className={article.locked ? 'mt-8 [mask-image:linear-gradient(to_bottom,black_calc(100%-9rem),transparent)]' : 'mt-8'}><ArticleBody body={article.body} /></div>
        {article.locked ? <BuyArticle article={article} signedIn={!!user} onBought={() => setRetry(value => value + 1)} /> : <div ref={end} aria-hidden className="h-px" />}

        <div className="kb-hide sticky bottom-28 z-20 mt-12 flex justify-center lg:bottom-6">
          <div className="glass flex h-12 items-center gap-1 rounded-full px-1.5">
            {article.published_at && !article.removed_at && (
              <>
                <button type="button" onClick={() => void like()} aria-pressed={article.liked} aria-label={`Like this article, ${article.likes} likes`} className="flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-transform hover:bg-white/10 active:scale-95">
                  <Heart size={19} className={article.liked ? 'fill-current text-pink-400' : ''} />{article.likes}
                </button>
                <button type="button" onClick={() => void share()} className="flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold hover:bg-white/10"><Share2 size={18} /><span className="max-[380px]:sr-only">Share</span></button>
                {news && <button type="button" onClick={() => void save()} aria-pressed={!!article.saved} className="flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold hover:bg-white/10"><Bookmark size={18} className={article.saved ? 'fill-current text-lune-300' : ''} /><span className="max-[380px]:sr-only">{article.saved ? 'Saved' : 'Save'}</span></button>}
              </>
            )}
            {user && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild><button type="button" aria-label="More options for this article" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"><MoreHorizontal size={19} /></button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="top">
                  {mine ? (
                    <>
                      {news && article.published_at && <DropdownMenuItem onSelect={() => setStats(true)}><BarChart3 className="mr-2 h-4 w-4" />See how it’s doing</DropdownMenuItem>}
                      {article.published_at && !article.removed_at && <DropdownMenuItem onSelect={() => setConfirm({ title: 'Take this article down?', description: 'It goes back to your drafts. Nobody else can read it until you publish it again.', action: 'Take it down', run: async () => { await api(`/api/articles/${article.id}`, { method: 'PATCH', body: { publish: false } }); setRetry(value => value + 1); showSuccess('Back in your drafts'); } })}><EyeOff className="mr-2 h-4 w-4" />Back to draft</DropdownMenuItem>}
                      <DropdownMenuItem className="text-red-300 focus:text-red-200" onSelect={() => setConfirm({ title: 'Delete this article?', description: 'It is gone for good, with its likes. This can’t be undone.', action: 'Delete', run: async () => { await api(`/api/articles/${article.id}`, { method: 'DELETE' }); showSuccess('Article deleted'); navigate('/articles', { replace: true }); } })}><Trash2 className="mr-2 h-4 w-4" />Delete article</DropdownMenuItem>
                    </>
                  ) : <DropdownMenuItem onSelect={() => setReporting(true)}><Flag className="mr-2 h-4 w-4" />Report article</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </article>
      {reporting && <ReportDialog target={{ type: 'article', id: article.id, label: `“${article.title}” by @${article.author.username}` }} onClose={() => setReporting(false)} />}
      {stats && <ArticleStats id={article.id} onClose={() => setStats(false)} />}
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
    </Layout>
  );
};

export default ArticleView;
