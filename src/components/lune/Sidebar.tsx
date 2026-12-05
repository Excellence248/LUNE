"use client";

import React, { useState } from 'react';
import {
  Home,
  Radio,
  Rocket,
  Briefcase,
  Wallet,
  Users,
  Settings,
  Image as ImageIcon,
  Bell,
  Vote,
  MessageCircle,
  Trophy,
  BarChart3,
  Crown,
  Gift,
  ArrowRightLeft,
  UserPlus,
  CandlestickChart,
  PieChart,
  ShieldAlert,
  Lock,
  Gavel,
  PlayCircle,
  LogOut,
  ChevronDown,
  BadgeCheck,
  Bookmark,
  Clapperboard,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Link, useLocation } from 'react-router-dom';
import { useWallet } from '@/context/WalletContext';
import { useUnreadMessages } from '@/hooks/useUnreadMessages';
import { showError } from '@/utils/toast';
import { LuneLogo } from './Brand';
import MoonCompanion from './MoonCompanion';

export const navSections = [
  {
    title: 'Social',
    items: [
      { icon: Home, label: 'Feed', path: '/' },
      { icon: Bell, label: 'Activity', path: '/notifications' },
      { icon: MessageCircle, label: 'Messages', path: '/messages' },
      { icon: Users, label: 'Communities', path: '/communities' },
      { icon: Bookmark, label: 'Saved', path: '/bookmarks' },
      { icon: Clapperboard, label: 'Watch', path: '/watch' },
      { icon: Radio, label: 'Spaces', path: '/spaces' },
      { icon: BadgeCheck, label: 'Premium', path: '/premium' },
    ],
  },
  {
    title: 'Earn',
    items: [
      { icon: Wallet, label: 'Wallet', path: '/wallet' },
      { icon: Trophy, label: 'Leaderboard', path: '/leaderboard' },
      { icon: Gift, label: 'Rewards', path: '/rewards' },
      { icon: BarChart3, label: 'Insights', path: '/insights' },
      { icon: Crown, label: 'Creator plan', path: '/creator' },
      { icon: UserPlus, label: 'Invite friends', path: '/referrals' },
    ],
  },
  {
    title: 'Markets',
    items: [
      { icon: CandlestickChart, label: 'Explorer', path: '/explorer' },
      { icon: PieChart, label: 'Analytics', path: '/analytics' },
    ],
  },
];

/** Pages still being built. They sit in a folded "Coming soon" list so nobody lands on one by surprise. */
export const comingSoon = [
  { icon: PlayCircle, label: 'Demo Trade', path: '/demo-trade' },
  { icon: Rocket, label: 'Launchpad', path: '/launchpad' },
  { icon: ShieldAlert, label: 'Degen Tools', path: '/degen-tools' },
  { icon: Lock, label: 'Staking', path: '/staking' },
  { icon: ImageIcon, label: 'NFTs', path: '/nfts' },
  { icon: Gavel, label: 'Live Auction', path: '/live-auction' },
  { icon: ArrowRightLeft, label: 'Bridge', path: '/bridge' },
  { icon: Vote, label: 'Governance', path: '/governance' },
  { icon: Briefcase, label: 'Jobs', path: '/jobs' },
];

/** Flat list kept for any consumer that imported it previously. */
export const navItems = [...navSections.flatMap(s => s.items), ...comingSoon];

const NavLink = ({
  icon: Icon,
  label,
  path,
  active,
  onClick,
  badge,
}: {
  icon: React.ElementType;
  label: string;
  path: string;
  active: boolean;
  onClick?: () => void;
  badge?: number;
}) => (
  <Link
    to={path}
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    className={cn(
      'relative flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] transition-all duration-200 group',
      active
        ? 'text-white bg-gradient-to-r from-lune-500/20 via-lune-500/[0.07] to-transparent'
        : 'text-white/50 hover:text-white hover:bg-white/[0.04] hover:translate-x-0.5'
    )}
  >
    {active && (
      <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-r-full bg-lune-400 shadow-[0_0_12px_2px_rgba(169,116,255,0.6)]" />
    )}
    <Icon
      size={18}
      strokeWidth={active ? 2.2 : 1.8}
      className={cn('transition-colors', active ? 'text-lune-300' : 'group-hover:text-lune-300')}
    />
    <span className={cn(active ? 'font-semibold' : 'font-medium')}>{label}</span>
    {!!badge && <span aria-label={`${badge} unread`} className="ml-auto min-w-[1.25rem] rounded-full bg-lune-500 px-1.5 text-center text-[11px] font-semibold leading-5 text-snow">{badge > 99 ? '99+' : badge}</span>}
  </Link>
);

const ComingSoon = ({ current, onClose }: { current: string; onClose?: () => void }) => {
  const inside = comingSoon.some(item => item.path === current);
  const [open, setOpen] = useState(inside);
  return (
    <div>
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/25 hover:text-white/50">
        Coming soon
        <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-0.5 opacity-70">
          {comingSoon.map(item => <NavLink key={item.path} {...item} active={current === item.path} onClick={onClose} />)}
        </div>
      )}
    </div>
  );
};

export const SidebarContent = ({ onClose }: { onClose?: () => void }) => {
  const location = useLocation();
  const { isAuthenticated, disconnect } = useWallet();
  const unreadMessages = useUnreadMessages();

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 pt-6 pb-4">
        <LuneLogo onClick={onClose} />
      </div>

      <nav className="flex-1 px-3 pb-4 overflow-y-auto custom-scrollbar space-y-5" aria-label="Main">
        {navSections.map(section => (
          <div key={section.title}>
            <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/25">
              {section.title}
            </p>
            <div className="space-y-0.5">
              {section.items.map(item => (
                <NavLink key={item.path} {...item} active={location.pathname === item.path || (item.path === '/messages' && location.pathname.startsWith('/messages/'))} badge={item.path === '/messages' ? unreadMessages : undefined} onClick={onClose} />
              ))}
            </div>
          </div>
        ))}
        <ComingSoon current={location.pathname} onClose={onClose} />
      </nav>

      <div className="hidden lg:block pt-3 border-t border-white/[0.06]">
        <MoonCompanion />
      </div>

      <div className="p-3 border-t border-white/[0.06] space-y-0.5">
        <NavLink icon={Settings} label="Settings" path="/settings" active={location.pathname === '/settings'} onClick={onClose} />
        {isAuthenticated && (
          <button
            onClick={() => {
              void disconnect().then(() => onClose?.()).catch(() => showError('Log out failed. Please retry.'));
            }}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] font-medium text-white/40 hover:text-red-300 hover:bg-red-500/[0.06] transition-all"
          >
            <LogOut size={18} strokeWidth={1.8} />
            <span>Log out</span>
          </button>
        )}
      </div>
    </div>
  );
};

const Sidebar = () => {
  return (
    <aside className="fixed left-0 top-0 h-screen w-72 hidden lg:flex flex-col z-50 glass-bar border-r">
      <SidebarContent />
    </aside>
  );
};

export default Sidebar;
