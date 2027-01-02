import { sized } from '@/lib/images';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import LevelBadge from '@/components/lune/LevelBadge';
import React, { useEffect, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { ProfileStats } from '@/context/SocialContext';

const STATS: { key: keyof ProfileStats; label: string; title?: string }[] = [
  { key: 'following', label: 'Following' },
  { key: 'followers', label: 'Followers' },
  { key: 'posts', label: 'Posts' },
  { key: 'likes_received', label: 'Likes', title: 'Likes on their posts' },
  { key: 'reposts_received', label: 'Reposts', title: 'Reposts of their posts' },
];
const formatCount = (value: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);

interface ProfileHeroProps {
  name: string;
  handle?: string;
  subtitle?: string;
  avatarUrl?: string;
  /** Profile banner image; the default night sky shows when empty or if it fails to load. */
  coverUrl?: string;
  bio?: string;
  actions?: React.ReactNode;
  footnote?: React.ReactNode;
  stats?: ProfileStats | null;
  /** On your own profile the level badge links to your rewards. */
  ownProfile?: boolean;
  /** Makes the Followers and Following counts tappable (opens the list of people). */
  onOpenFollows?: (kind: 'followers' | 'following') => void;
}

/** Cover + identity block shared by the own-profile and public-profile pages. */
const ProfileHero = ({ name, handle, subtitle, avatarUrl, coverUrl, bio, actions, footnote, stats, ownProfile = false, onOpenFollows }: ProfileHeroProps) => {
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => { setCoverFailed(false); }, [coverUrl]);
  const cover = coverUrl && !coverFailed ? coverUrl : '';
  return (
  <section>
    <div className="relative h-44 md:h-64 overflow-hidden border-b border-white/[0.06]">
      {cover ? (
        <img src={sized(cover, 1280)} alt="" onError={() => setCoverFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_120%,hsl(271_91%_55%/0.55),transparent_55%),radial-gradient(ellipse_at_10%_-20%,hsl(250_90%_50%/0.35),transparent_50%),linear-gradient(180deg,hsl(262_50%_8%),hsl(260_40%_4%))]" />
          <div className="absolute inset-0 lune-stars opacity-80" />
          {/* moonrise */}
          <div className="absolute -bottom-40 right-[8%] h-64 w-64 md:h-80 md:w-80 rounded-full bg-gradient-to-b from-lune-200/50 to-lune-500/10 blur-[2px] shadow-[0_0_120px_40px_rgba(145,71,245,0.35)]" />
        </>
      )}
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background to-transparent" />
    </div>

    <div className="px-4 md:px-10 max-w-4xl -mt-14 md:-mt-16 relative z-10">
      <div className="flex items-end justify-between gap-4">
        <Avatar className="h-28 w-28 rounded-[2rem] ring-4 ring-background shadow-[0_0_0_6px_hsl(271_91%_65%/0.25),0_20px_50px_-10px_rgba(0,0,0,0.8)] md:h-32 md:w-32">
          <AvatarImage src={avatarUrl} className="object-cover" />
          <AvatarFallback className="rounded-[2rem] bg-gradient-to-br from-lune-400 to-lune-800 text-4xl font-display font-bold text-snow">
            {name?.[0]?.toUpperCase() || 'U'}
          </AvatarFallback>
        </Avatar>
      </div>
      {/* One set of buttons: under the name on a phone, beside the picture on a wide screen. */}
      {actions && <div className="mt-4 flex flex-wrap gap-2 max-md:[&_a]:h-9 max-md:[&_button]:h-9 max-md:[&_button]:px-3 max-md:[&_button]:text-[13px] md:absolute md:right-10 md:top-20 md:mt-0 md:justify-end">{actions}</div>}

      <div className="mt-4 space-y-3">
        <div>
          <h1 className="break-words font-display text-2xl md:text-[2rem] font-bold leading-tight">{name} <VerifiedBadge username={handle} /></h1>
          {handle && <p className="break-all text-white/40 text-sm">@{handle}</p>}
          {subtitle && <p className="break-all text-white/40 text-sm font-mono">{subtitle}</p>}
        </div>
        {handle && <LevelBadge username={handle} own={ownProfile} />}
        {bio !== undefined && (
          <p className="selectable whitespace-pre-wrap break-words text-white/75 leading-relaxed max-w-2xl">
            {bio || <span className="text-white/35 italic">No bio yet.</span>}
          </p>
        )}
        {stats && (
          <dl className="grid max-w-xl grid-cols-5 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] text-sm shadow-[0_14px_36px_-22px_rgba(0,0,0,0.8)]" aria-label="Profile stats">
            {STATS.map(stat => {
              const body = (
                <>
                  <dt className="order-2 text-[11px] text-white/50 sm:text-xs">{stat.label}</dt>
                  <dd className="font-display text-lg font-semibold tabular-nums text-white">{formatCount(stats[stat.key])}</dd>
                </>
              );
              if (onOpenFollows && (stat.key === 'followers' || stat.key === 'following')) {
                const kind = stat.key;
                return (
                  <button key={stat.key} type="button" onClick={() => onOpenFollows(kind)} aria-label={`See ${stat.label.toLowerCase()}`}
                    className="flex flex-col items-center px-1 py-3 sm:px-2 hover:bg-lune-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lune-400">
                    {body}
                  </button>
                );
              }
              return <div key={stat.key} className="flex flex-col items-center px-1 py-3 sm:px-2" title={stat.title}>{body}</div>;
            })}
          </dl>
        )}
        {footnote && <p className="text-xs text-white/30">{footnote}</p>}
      </div>
    </div>
  </section>
  );
};

export default ProfileHero;
