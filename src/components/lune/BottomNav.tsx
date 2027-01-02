"use client";

import { useEffect, useRef, useState } from 'react';
import { Home, Search, Plus, MessageCircle, User } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import CreatePost from '@/components/lune/CreatePost';
import { COMPOSE } from '@/components/lune/Shortcuts';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';
import { useGlassSlider } from '@/hooks/useGlassSlider';
import { useUnreadMessages } from '@/hooks/useUnreadMessages';

// Four tabs in one capsule, and a separate "+" to write a post. Activity is the bell at the top; Communities,
// Wallet and the rest are in the menu behind your picture.
const tabs = [
  { icon: Home, label: 'Home', path: '/' },
  { icon: Search, label: 'Search', path: '/search' },
  { icon: MessageCircle, label: 'Messages', path: '/messages' },
  { icon: User, label: 'Profile', path: '/profile' },
];

// Every page draws its own bar, so the glass remembers where it was and glides on from there.
let lastTab = -1;

/**
 * Shrinks the bar to icons while you scroll down, so the feed gets the room, and grows it back when you scroll
 * up, reach the top or the end, or open a new page. It never leaves the screen: every tab is always one tap away.
 */
const useCompactOnScroll = (resetKey: string) => {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    setCompact(false);
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - last;
      last = y;
      const nearTop = y < 24;
      const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 24;
      if (nearTop || nearBottom || delta < -4) setCompact(false);
      else if (delta > 4) setCompact(true);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [resetKey]);
  return compact;
};

const BottomNav = () => {
  const location = useLocation();
  const unreadMessages = useUnreadMessages();
  const compact = useCompactOnScroll(location.pathname);
  // The "+" opens a post box right where you are, on any page: no scrolling back to the top of Home.
  const [composing, setComposing] = useState(false);
  const navigate = useNavigate();
  useEffect(() => { const open = () => setComposing(true); window.addEventListener(COMPOSE, open); return () => window.removeEventListener(COMPOSE, open); }, []);
  const active = tabs.findIndex(({ path }) => location.pathname === path || (path !== '/' && location.pathname.startsWith(`${path}/`)));
  const from = useRef(lastTab);
  useEffect(() => { lastTab = active; }, [active]);
  const slider = useGlassSlider({ count: tabs.length, index: active, from: from.current, onSelect: index => navigate(tabs[index].path) });

  return (
    <div className="kb-hide edge-bottom pointer-events-none fixed inset-x-0 bottom-0 z-50 pt-10 lg:hidden">
      <div
        className={cn(
          'mx-auto flex items-center gap-2 px-3 pb-[max(12px,env(safe-area-inset-bottom))] transition-[max-width] duration-300 ease-out motion-reduce:transition-none',
          compact ? 'max-w-[19rem]' : 'max-w-[28rem]',
        )}
      >
        <nav
          aria-label="Primary"
          {...slider.bind}
          className={cn(
            'glass pointer-events-auto min-w-0 flex-1 touch-none select-none rounded-full p-1 transition-[height] duration-300 ease-out motion-reduce:transition-none',
            compact ? 'h-12' : 'h-16',
          )}
        >
          <div ref={slider.track} className="relative grid h-full grid-cols-4">
          <motion.span {...slider.glass} aria-hidden data-held={slider.held || undefined} className="glass-thumb pointer-events-none absolute inset-y-0 left-0 rounded-full" />
          {tabs.map((item, index) => {
            const isActive = index === active;
            const lit = slider.held ? index === slider.over : isActive;
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-label={item.path === '/messages' && unreadMessages > 0 ? `${item.label}, ${unreadMessages} unread` : item.label}
                aria-current={isActive ? 'page' : undefined}
                // Tapping the tab you are on goes back to the top, as people expect from a phone app.
                onClick={() => { if (location.pathname === item.path) window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                draggable={false}
                className="relative flex min-w-0 flex-col items-center justify-center rounded-full transition-transform active:scale-95"
              >
                <span className={cn('relative transition-transform duration-200 ease-out motion-reduce:transition-none', slider.held && lit && '-translate-y-0.5 scale-[1.18]')}>
                  <item.icon
                    size={22}
                    strokeWidth={lit ? 2.3 : 1.9}
                    className={cn('transition-colors', lit ? 'text-lune-300' : 'text-white/80')}
                  />
                  {item.path === '/messages' && unreadMessages > 0 && (
                    <span aria-hidden className="absolute -right-2.5 -top-1.5 min-w-[1rem] rounded-full bg-lune-500 px-1 text-center text-[10px] font-semibold leading-4 text-snow">{unreadMessages > 99 ? '99+' : unreadMessages}</span>
                  )}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'relative overflow-hidden text-[10.5px] font-medium leading-4 transition-all duration-300 motion-reduce:transition-none',
                    compact ? 'max-h-0 opacity-0' : 'mt-0.5 max-h-4 opacity-100',
                    lit ? 'text-white' : 'text-white/70',
                  )}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
          </div>
        </nav>
        <button
          type="button"
          onClick={() => setComposing(true)}
          aria-label="Write a post"
          className={cn('glass-accent pointer-events-auto flex shrink-0 items-center justify-center rounded-full transition-all duration-300 ease-out active:scale-90 motion-reduce:transition-none', compact ? 'h-12 w-12' : 'h-16 w-16')}
        >
          <Plus size={compact ? 22 : 27} strokeWidth={2.4} />
        </button>
      </div>
      <Sheet open={composing} onOpenChange={setComposing}>
        <SheetContent side="bottom" className="pointer-events-auto max-h-[88dvh] overflow-y-auto p-0">
          <SheetTitle className="px-5 pt-5 font-display text-lg">New post</SheetTitle>
          <SheetDescription className="sr-only">Write a post and share it with Lune.</SheetDescription>
          {composing && <CreatePost autoFocus onPosted={() => setComposing(false)} />}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default BottomNav;
