"use client";

import { useState } from 'react';
import { Bell, Menu, LogOut, User, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarContent } from './Sidebar';
import PriceTicker from './PriceTicker';
import PeopleSearch from './PeopleSearch';
import { LuneLogo } from './Brand';
import { useWallet } from '@/context/WalletContext';
import { useSocial } from '@/context/SocialContext';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { displayNameOf } from '@/lib/names';
import { showError } from '@/utils/toast';

const iconBtn =
  'relative h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.06] transition-colors';
// The round glass buttons for Search and Activity on a phone.
const roundBtn = 'max-lg:h-11 max-lg:w-11 max-lg:bg-white/[0.08] max-lg:ring-1 max-lg:ring-white/10 max-lg:text-white';

const TopBar = () => {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const { isAuthenticated, user, disconnect } = useWallet();
  const { unreadCount } = useSocial();

  const displayName = user ? displayNameOf(user) : 'Account';

  return (
    <header className="h-[calc(4rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] lg:h-[72px] lg:pt-0 glass-bar border-b sticky top-0 z-40 px-3 md:px-6 lg:px-10 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 lg:gap-4 flex-1 min-w-0">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            {isAuthenticated && user ? (
              // On a phone your picture and name are the way into the menu, like a profile header.
              <button className="flex min-w-0 items-center gap-2.5 rounded-full py-1 pr-2 text-left lg:hidden" aria-label="Open menu">
                <Avatar className="h-11 w-11 shrink-0 ring-2 ring-lune-400/40 shadow-[0_0_18px_-2px_hsl(271_91%_65%/0.6)]">
                  <AvatarImage src={user.avatar} className="object-cover" />
                  <AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 text-snow text-sm font-semibold">{displayName[0]?.toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 leading-tight">
                  <span className="block truncate font-display text-[15px] font-semibold text-white">{displayName}</span>
                  <span className="block truncate text-xs text-white/50">@{user.username}</span>
                </span>
              </button>
            ) : (
              <button className={`${iconBtn} lg:hidden`} aria-label="Open menu">
                <Menu size={20} />
              </button>
            )}
          </SheetTrigger>
          <SheetContent side="left" className="p-0 w-72 glass-strong border-white/10">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SidebarContent onClose={() => setMenuOpen(false)} />
          </SheetContent>
        </Sheet>

        {!isAuthenticated && <LuneLogo className="lg:hidden [&>span:last-child]:hidden sm:[&>span:last-child]:inline" />}

        <PeopleSearch />

        <PriceTicker />
      </div>

      <div className="flex items-center gap-1 md:gap-2">
        <button onClick={() => navigate('/notifications')} className={`${iconBtn} ${roundBtn}`} aria-label="Activity">
          <Bell size={19} />
          {unreadCount > 0 && (
            <span className="absolute top-2 right-2.5 w-2 h-2 bg-lune-400 rounded-full ring-2 ring-background shadow-[0_0_8px_rgba(169,116,255,0.9)]" />
          )}
        </button>

        {isAuthenticated ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="flex items-center gap-2 rounded-full pl-1 pr-1 md:pr-3 py-1 hover:bg-white/[0.06] transition-colors max-lg:hidden"
                aria-label="Account menu"
              >
                <Avatar className="w-8 h-8 ring-2 ring-lune-500/40">
                  <AvatarImage src={user?.avatar} />
                  <AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 text-snow text-xs font-semibold">
                    {displayName[0]?.toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="hidden md:block text-sm font-medium max-w-[120px] truncate">{displayName}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-60 glass-strong backdrop-blur-2xl border-white/10 rounded-2xl p-1.5 text-white"
            >
              <DropdownMenuLabel className="px-2.5 py-2">
                <p className="text-sm font-semibold truncate">{displayName}</p>
                <p className="text-xs font-normal text-white/40 truncate" title={user?.email || user?.walletAddress || undefined}>{user?.email || user?.walletAddress}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="bg-white/10" />
              <DropdownMenuItem onClick={() => navigate('/profile')} className="rounded-xl gap-2.5 py-2 focus:bg-white/[0.06]">
                <User size={16} /> Profile
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')} className="rounded-xl gap-2.5 py-2 focus:bg-white/[0.06]">
                <Settings size={16} /> Settings
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-white/10" />
              <DropdownMenuItem
                onClick={() => disconnect().catch(() => showError('Log out failed. Please retry.'))}
                className="rounded-xl gap-2.5 py-2 text-red-300 focus:text-red-200 focus:bg-red-500/10"
              >
                <LogOut size={16} /> Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <>
            <Button asChild variant="ghost" className="rounded-full px-2 text-xs text-white/70 sm:px-3 sm:text-sm"><Link to="/signin">Log in</Link></Button>
            <Button asChild className="rounded-full bg-lune-500 px-3 text-xs text-snow hover:bg-lune-600 sm:text-sm md:px-5"><Link to="/signup">Sign up</Link></Button>
          </>
        )}
      </div>
    </header>
  );
};

export default TopBar;
