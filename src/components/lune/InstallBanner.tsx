import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { useWallet } from '@/context/WalletContext';

const DISMISSED = 'lune_install_dismissed_at';
const VISITS = 'lune_visits';
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const recentlyDismissed = () => { try { return Date.now() - Number(localStorage.getItem(DISMISSED) || 0) < TWO_WEEKS; } catch { return true; } };

// The browser offers installing once; keep that offer for when the banner is shown.
let deferred: InstallEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferred = event as InstallEvent; });
}

/**
 * "Add Lune to your home screen", on phones, for signed-in members on their second visit or later.
 * Android gets an Install button; iPhone gets the Share → Add to Home Screen steps (needed there for
 * notifications too). Dismissed, it stays away for two weeks.
 */
const InstallBanner = () => {
  const { user } = useWallet();
  const [mode, setMode] = useState<'android' | 'ios' | null>(null);

  useEffect(() => {
    if (!user || installed() || recentlyDismissed() || !window.matchMedia('(pointer: coarse)').matches) return;
    // Count visits (one per browser session), and only suggest installing from the second one.
    let visits = 1;
    try {
      visits = Number(localStorage.getItem(VISITS) || 0);
      if (!sessionStorage.getItem(VISITS)) { visits += 1; localStorage.setItem(VISITS, String(visits)); sessionStorage.setItem(VISITS, '1'); }
    } catch { /* private mode */ }
    if (visits < 2) return;
    const timer = window.setTimeout(() => setMode(deferred ? 'android' : isIos() ? 'ios' : null), 4000);
    return () => window.clearTimeout(timer);
  }, [user?.id]);

  if (!mode) return null;
  const dismiss = () => { setMode(null); try { localStorage.setItem(DISMISSED, String(Date.now())); } catch { /* private mode */ } };
  const install = async () => {
    if (!deferred) return dismiss();
    await deferred.prompt();
    await deferred.userChoice.catch(() => undefined);
    deferred = null;
    dismiss();
  };

  return (
    <div className="mx-4 mt-4 flex items-center gap-3 rounded-2xl border border-lune-400/25 bg-lune-500/10 px-4 py-3 md:mx-10">
      <img src="/lune-mascot.jpg" alt="" className="h-10 w-10 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-white">Add Lune to your home screen</p>
        {mode === 'ios'
          ? <p className="text-xs text-white/60">Tap <Share size={12} className="inline -mt-0.5" /> Share, then “Add to Home Screen”. You’ll also get notifications.</p>
          : <p className="text-xs text-white/60">Open it like an app, full screen, in one tap.</p>}
      </div>
      {mode === 'android' && <button type="button" onClick={() => void install()} className="lune-btn h-8 shrink-0 px-3 text-xs"><Download size={14} className="mr-1" />Install</button>}
      <button type="button" onClick={dismiss} aria-label="Not now" className="shrink-0 text-white/40 hover:text-white"><X size={16} /></button>
    </div>
  );
};

export default InstallBanner;
