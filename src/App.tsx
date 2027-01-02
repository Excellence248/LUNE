import { Suspense, lazy, useEffect, type ComponentType } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import RouteEffects from "@/components/RouteEffects";
import { Loader2 } from "lucide-react";
import { AppWrapper } from "./components/lune/AppWrapper";
import RequireAccount from "./components/auth/RequireAccount";
import Shortcuts from "./components/lune/Shortcuts";
import AgeGate from "./components/auth/AgeGate";
import SecondStepGate from "./components/auth/SecondStepGate";
// The feed is the first screen almost everyone sees, so it ships with the app. Every other page is
// downloaded the first time it is opened, which keeps the first load small on phones.
import Index from "./pages/Index";

const RELOADED = "lune_chunk_reload";

/**
 * Loads a page on demand. Right after a new version is deployed, an open tab may ask for a file that no
 * longer exists; then the page reloads once to pick up the new version instead of showing an error.
 */
const page = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy(async () => {
    try {
      const module = await load();
      try { sessionStorage.removeItem(RELOADED); } catch { /* private mode */ }
      return module;
    } catch (error) {
      let reloaded = false;
      try { reloaded = sessionStorage.getItem(RELOADED) === "1"; sessionStorage.setItem(RELOADED, "1"); } catch { /* private mode */ }
      if (!reloaded) { window.location.reload(); return new Promise<{ default: T }>(() => undefined); }
      throw error;
    }
  });

const loadMessages = () => import("./pages/Messages");
const loadPostDetail = () => import("./pages/PostDetail");
const loadUserProfile = () => import("./pages/UserProfile");
const loadNotifications = () => import("./pages/Notifications");
const loadCommunities = () => import("./pages/Communities");

const SignIn = page(() => import("./pages/SignIn"));
const SignUp = page(() => import("./pages/SignUp"));
const AuthCallback = page(() => import("./pages/AuthCallback"));
const EmailLink = page(() => import("./pages/EmailLink"));
const ResetPassword = page(() => import("./pages/ResetPassword"));
const Welcome = page(() => import("./pages/Welcome"));
const PostDetail = page(loadPostDetail);
const Launchpad = page(() => import("./pages/Launchpad"));
const LaunchpadDetail = page(() => import("./pages/LaunchpadDetail"));
const Spaces = page(() => import("./pages/Spaces"));
const SpaceReplay = page(() => import("./pages/SpaceReplay"));
const LiveSpace = page(() => import("./pages/LiveSpace"));
const Premium = page(() => import("./pages/Premium"));
const Wallet = page(() => import("./pages/Wallet"));
const Jobs = page(() => import("./pages/Jobs"));
const Communities = page(loadCommunities);
const Articles = page(() => import("./pages/Articles"));
const ArticleView = page(() => import("./pages/ArticleView"));
const ArticleEditor = page(() => import("./pages/ArticleEditor"));
const Search = page(() => import("./pages/Search"));
const Bookmarks = page(() => import("./pages/Bookmarks"));
const CommunityDetail = page(() => import("./pages/CommunityDetail"));
const Profile = page(() => import("./pages/Profile"));
const UserProfile = page(loadUserProfile);
const Trade = page(() => import("./pages/Trade"));
const DemoTrade = page(() => import("./pages/DemoTrade"));
const NFTs = page(() => import("./pages/NFTs"));
const LiveAuction = page(() => import("./pages/LiveAuction"));
const Notifications = page(loadNotifications);
const Settings = page(() => import("./pages/Settings"));
const Governance = page(() => import("./pages/Governance"));
const Messages = page(loadMessages);
const Leaderboard = page(() => import("./pages/Leaderboard"));
const Rewards = page(() => import("./pages/Rewards"));
const Insights = page(() => import("./pages/Insights"));
const Watch = page(() => import("./pages/Watch"));
const Creator = page(() => import("./pages/Creator"));
const Bridge = page(() => import("./pages/Bridge"));
const Referrals = page(() => import("./pages/Referrals"));
const Explorer = page(() => import("./pages/Explorer"));
const Analytics = page(() => import("./pages/Analytics"));
const DegenTools = page(() => import("./pages/DegenTools"));
const Staking = page(() => import("./pages/Staking"));
const TokenDetail = page(() => import("./pages/TokenDetail"));
const NotFound = page(() => import("./pages/NotFound"));

/** Shown for the moment a page is being downloaded the first time. */
const PageLoading = () => (
  <div role="status" aria-label="Loading" className="flex min-h-screen items-center justify-center">
    <Loader2 className="h-6 w-6 animate-spin text-lune-300/70" />
  </div>
);

/** Once the app is idle, quietly fetch the pages people open most, so tapping them is instant. */
const Prefetch = () => {
  useEffect(() => {
    const run = () => { [loadMessages, loadPostDetail, loadUserProfile, loadNotifications, loadCommunities].forEach(load => void load().catch(() => undefined)); };
    const idle = (window as Window & { requestIdleCallback?: (callback: () => void) => number }).requestIdleCallback;
    const timer = window.setTimeout(() => (idle ? idle(run) : run()), 2500);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
};

const App = () => (
  <AppWrapper>
    <BrowserRouter>
      <RouteEffects />
      <SecondStepGate>
      <AgeGate>
      <Prefetch />
      <Shortcuts />
      <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/forgot-password" element={<EmailLink purpose="recovery" />} />
        <Route path="/confirm-email" element={<EmailLink purpose="confirmation" />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/welcome" element={<RequireAccount><Welcome /></RequireAccount>} />
        <Route path="/" element={<Index />} />
        <Route path="/post/:id" element={<PostDetail />} />
        <Route path="/explorer" element={<Explorer />} />
        <Route path="/token/:symbol" element={<TokenDetail />} />
        <Route path="/launchpad" element={<Launchpad />} />
        <Route path="/launchpad/:id" element={<LaunchpadDetail />} />
        <Route path="/degen-tools" element={<DegenTools />} />
        <Route path="/staking" element={<Staking />} />
        <Route path="/premium" element={<Premium />} />
        <Route path="/spaces" element={<Spaces />} />
        <Route path="/spaces/replay/:id" element={<SpaceReplay />} />
        <Route path="/spaces/:id" element={<LiveSpace />} />
        <Route path="/wallet" element={<Wallet />} />
        <Route path="/jobs" element={<Jobs />} />
        <Route path="/communities" element={<Communities />} />
        <Route path="/articles" element={<Articles />} />
        <Route path="/articles/new" element={<RequireAccount><ArticleEditor /></RequireAccount>} />
        <Route path="/articles/:id" element={<ArticleView />} />
        <Route path="/articles/:id/edit" element={<RequireAccount><ArticleEditor /></RequireAccount>} />
        <Route path="/search" element={<Search />} />
        <Route path="/bookmarks" element={<Bookmarks />} />
        <Route path="/communities/:slug" element={<CommunityDetail />} />
        <Route path="/profile" element={<RequireAccount><Profile /></RequireAccount>} />
        <Route path="/profile/:username" element={<UserProfile />} />
        <Route path="/trade/:symbol" element={<Trade />} />
        <Route path="/demo-trade" element={<DemoTrade />} />
        <Route path="/nfts" element={<NFTs />} />
        <Route path="/live-auction" element={<LiveAuction />} />
        <Route path="/notifications" element={<RequireAccount><Notifications /></RequireAccount>} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/governance" element={<Governance />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:username" element={<Messages />} />
        <Route path="/messages/g/:groupId" element={<Messages />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/rewards" element={<Rewards />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/watch" element={<Watch />} />
        <Route path="/creator" element={<Creator />} />
        <Route path="/bridge" element={<Bridge />} />
        <Route path="/referrals" element={<Referrals />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </AgeGate>
      </SecondStepGate>
    </BrowserRouter>
  </AppWrapper>
);

export default App;
