import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Newspaper, PenLine } from 'lucide-react';
import ArticleList, { type ArticleFeed } from '@/components/articles/ArticleList';
import { EmptyState, PageHeader } from '@/components/lune/Brand';
import Layout from '@/components/lune/Layout';
import Segmented from '@/components/lune/Segmented';
import { BadgeSeal } from '@/components/lune/VerifiedBadge';
import { useFeatures } from '@/lib/features';
import { useWallet } from '@/context/WalletContext';

const FEEDS: [ArticleFeed, string][] = [['latest', 'Latest'], ['following', 'Following'], ['saved', 'Saved'], ['mine', 'Mine']];
const EMPTY: Record<ArticleFeed, [string, string]> = {
  latest: ['No articles yet', 'The first one could be yours.'],
  following: ['Nothing from people you follow', 'When someone you follow publishes an article, it shows up here.'],
  saved: ['Your reading list is empty', 'Tap Save on an article to keep it here for later. Only you can see this list.'],
  mine: ['You haven’t written anything yet', 'Drafts are saved as you type, and only you can see them.'],
};

/** What blue and gold ticks get here, for a member who has neither. */
const TickNeeded = () => (
  <aside className="lune-card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center" aria-label="Who can write">
    <span className="flex shrink-0 -space-x-2 text-3xl"><BadgeSeal tier="blue" /><BadgeSeal tier="gold" /></span>
    <p className="flex-1 text-sm leading-relaxed text-white/70"><span className="block font-semibold text-white">Everyone can read. Blue and gold ticks can write.</span>Get a tick to publish your own long-form articles, with a cover, headings and pictures.</p>
    <Link to="/premium" className="lune-btn h-11 shrink-0 text-sm">Get a tick</Link>
  </aside>
);

const Articles = () => {
  const { user } = useWallet();
  const { news } = useFeatures();
  const [feed, setFeed] = useState<ArticleFeed>('latest');
  // Comes from the server with the list, so it follows the tick itself, not what this page guesses.
  const [canWrite, setCanWrite] = useState<boolean | null>(null);
  const shown = user ? feed : 'latest';
  const [title, text] = EMPTY[shown];
  return (
    <Layout>
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow="Articles" icon={Newspaper} title="Long reads" description="Stories, guides and ideas from verified writers on Lune."
          actions={canWrite ? <Link to="/articles/new" className="lune-btn h-11 text-sm"><PenLine size={16} />Write</Link> : undefined} className="mb-6 md:mb-8" />
        {user && canWrite === false && <TickNeeded />}
        {user && <Segmented label="Articles" value={feed} onChange={(next: ArticleFeed) => setFeed(next)} options={news ? FEEDS : FEEDS.filter(([key]) => key !== 'saved')} className="mb-6 sm:max-w-md" />}
        <ArticleList key={`${user?.id ?? 'guest'}-${shown}`} feed={shown} onLoaded={page => setCanWrite(page.available ? page.can_write : null)}
          empty={<div className="lune-card"><EmptyState icon={Newspaper} title={title}>{text}</EmptyState></div>} />
      </div>
    </Layout>
  );
};

export default Articles;
