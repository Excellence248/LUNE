"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Home, Search, Plus, MessageCircle, User } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import CreatePost from '@/components/lune/CreatePost';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';
import { useUnreadMessages } from '@/hooks/useUnreadMessages';

// Two tabs, a raised "+" to write a post, then two more. Activity is the bell at the top; Communities, Wallet and the
// rest are in the menu behind your picture.
const left = [
  { icon: Home, label: 'Home', path: '/' },
  { icon: Search, label: 'Search', path: '/search' },
];
const right = [
  { icon: MessageCircle, label: 'Messages', path: '/messages' },
  { icon: User, label: 'Profile', path: '/profile' },
];

/**
 * Hides the bar while the page is being scrolled down, so the feed gets the whole screen, and brings it
 * back when you scroll up, when you stop for a moment, at the very top or bottom of the page, and on a new page.
 */
const useHideOnScroll = (resetKey: string) => {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    let last = window.scrollY;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - last;
      last = y;
      const nearTop = y < 24;
      const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 24;
      clearTimeout(idle);
      if (nearTop || nearBottom || delta < -4) { setHidden(false); return; }
      if (delta > 4) setHidden(true);
      idle = setTimeout(() => setHidden(false), 500);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); clearTimeout(idle); };
  }, [resetKey]);
  return hidden;
};

const BottomNav = () => {
  const location = useLocation();
  const unreadMessages = useUnreadMessages();
  const hidden = useHideOnScroll(location.pathname);
  const wrapper = useRef<HTMLDivElement>(null);
  // The "+" opens a post box right where you are, on any page: no scrolling back to the top of Home.
  const [composing, setComposing] = useState(false);

  // While hidden the bar must not be reachable by keyboard or screen reader either.
  useEffect(() => { wrapper.current?.toggleAttribute('inert', hidden); }, [hidden]);

  return (
    <div
      ref={wrapper}
      className={cn(
        'lg:hidden fixed bottom-0 inset-x-0 z-50 pointer-events-none transition-transform duration-300 ease-out motion-reduce:transition-none',
        hidden && 'translate-y-[calc(100%+1rem)]',
      )}
    >
      {/* Fade so content scrolls under the bar instead of colliding with it */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-background via-background/80 to-transparent" />
      <nav
        aria-label="Primary"
        className="relative mx-auto mb-[max(12px,env(safe-area-inset-bottom))] w-[calc(100%-24px)] max-w-md h-16 rounded-[1.75rem] glass grid grid-cols-5 px-1.5 pointer-events-auto overflow-visible"
      >
        {[...left, null, ...right].map(item => {
          if (!item) {
            return (
              <div key="compose" className="relative flex justify-center">
                <span aria-hidden className="pointer-events-none absolute -top-6 h-14 w-14 rounded-full bg-lune-400/60 blur-md motion-safe:animate-pulse" />
                <button type="button" onClick={() => setComposing(true)} aria-label="Write a post" className="absolute -top-6 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-b from-lune-400 to-lune-600 text-snow shadow-[0_0_0_4px_hsl(var(--background)),0_12px_30px_-6px_hsl(271_91%_60%/0.85)] transition-transform active:scale-95">
                  <Plus size={26} strokeWidth={2.4} />
                </button>
              </div>
            );
          }
          const isActive = item.path === '/' ? location.pathname === '/' : location.pathname === item.path || location.pathname.startsWith(item.path + '/');
          return (
            <Link
              key={item.path}
              to={item.path}
              aria-current={isActive ? 'page' : undefined}
              className="relative flex flex-col items-center justify-center gap-1"
            >
              {isActive && (
                <motion.span
                  layoutId="bottomnav-pill"
                  className="absolute inset-x-1 inset-y-1.5 rounded-2xl bg-lune-500/15 ring-1 ring-lune-400/20"
                  transition={{ type: 'spring', bounce: 0.25, duration: 0.5 }}
                />
              )}
              <span className="relative">
                <item.icon
                  size={20}
                  strokeWidth={isActive ? 2.2 : 1.8}
                  className={cn('transition-colors', isActive ? 'text-lune-300' : 'text-white/45')}
                />
                {item.path === '/messages' && unreadMessages > 0 && (
                  <span aria-label={unreadMessages + ' unread'} className='absolute -top-1.5 -right-2.5 min-w-[1rem] rounded-full bg-lune-500 px-1 text-center text-[10px] font-semibold leading-4 text-snow'>{unreadMessages > 99 ? '99+' : unreadMessages}</span>
                )}
              </span>
              <span
                className={cn(
                  'relative text-[10px] font-medium transition-colors',
                  isActive ? 'text-white' : 'text-white/40'
                )}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
      <Sheet open={composing} onOpenChange={setComposing}>
        <SheetContent side="bottom" className="pointer-events-auto max-h-[92dvh] overflow-y-auto rounded-t-3xl border-white/10 glass-strong p-0 pb-[env(safe-area-inset-bottom)]">
          <SheetTitle className="px-5 pt-5 font-display text-lg">New post</SheetTitle>
          <SheetDescription className="sr-only">Write a post and share it with Lune.</SheetDescription>
          {composing && <CreatePost autoFocus onPosted={() => setComposing(false)} />}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default BottomNav;
