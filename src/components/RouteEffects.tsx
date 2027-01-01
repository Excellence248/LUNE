import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const TITLES: Record<string, string> = {
  '': 'Home', signin: 'Log in', signup: 'Sign up', welcome: 'Welcome', explorer: 'Explorer', premium: 'Premium', spaces: 'Spaces',
  wallet: 'Wallet', jobs: 'Jobs', communities: 'Communities', search: 'Search', articles: 'Articles', bookmarks: 'Saved posts', profile: 'Profile',
  notifications: 'Notifications', settings: 'Settings', messages: 'Messages', leaderboard: 'Leaderboard', rewards: 'Rewards',
  insights: 'Insights', watch: 'Watch', creator: 'Creator plan', referrals: 'Referrals', governance: 'Governance', nfts: 'NFTs', staking: 'Staking', bridge: 'Bridge',
};

/**
 * On every page change: start at the top (going Back keeps the browser's own position), and give the tab a title
 * that says where you are, so several open tabs and the history list are readable.
 */
const RouteEffects = () => {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0);
    const page = TITLES[pathname.split('/')[1] ?? ''];
    document.title = page && pathname !== '/' ? `${page} · Lune` : 'Lune Protocol';
  }, [pathname, type]);
  return null;
};

export default RouteEffects;
