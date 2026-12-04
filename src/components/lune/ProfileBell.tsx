import { useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useBell, type Bell as BellState } from '@/lib/bells';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';

const ALL: BellState = { posts: true, stories: true, live: true };

/**
 * The bell on someone's profile (for people who follow them): choose to be told when they post, add to their
 * story or go live. It is off until you ring it, and unfollowing switches it off.
 */
const ProfileBell = ({ targetId, name }: { targetId: string; name: string }) => {
  const { bell, available, save } = useBell(targetId, true);
  const [busy, setBusy] = useState(false);
  if (!available) return null;

  const change = async (next: BellState, message?: string) => {
    if (busy) return;
    setBusy(true);
    try { await save(next); if (message) showSuccess(message); }
    catch (error) { showError(error instanceof Error ? error.message : 'The bell could not be changed. Try again.'); }
    finally { setBusy(false); }
  };
  const Icon = bell ? BellRing : Bell;
  const toggle = (key: keyof BellState) => (checked: boolean) => void change({ ...(bell ?? { posts: false, stories: false, live: false }), [key]: checked },
    !bell && checked ? `You’ll be told when ${name} posts, adds to their story or goes live. Change it any time with the bell.` : undefined);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={busy} aria-label={bell ? `Notifications for ${name}: on` : `Get notifications for ${name}`} title={bell ? 'Notifications on' : 'Get notified'}
          className={cn('flex h-10 w-10 items-center justify-center rounded-full border transition-colors disabled:opacity-60', bell ? 'border-lune-400/60 bg-lune-500/20 text-lune-200' : 'border-white/15 text-white/70 hover:border-lune-400/40 hover:text-white')}>
          <Icon size={18} className={cn(bell && 'fill-current')} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal text-white/60">Tell me when {name}…</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={!!bell?.posts} onCheckedChange={toggle('posts')} onSelect={event => event.preventDefault()}>posts something</DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={!!bell?.stories} onCheckedChange={toggle('stories')} onSelect={event => event.preventDefault()}>adds to their story</DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={!!bell?.live} onCheckedChange={toggle('live')} onSelect={event => event.preventDefault()}>goes live</DropdownMenuCheckboxItem>
        {bell ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void change({ posts: false, stories: false, live: false }, 'Notifications turned off.')} className="text-red-300 focus:text-red-200">Turn off</DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void change(ALL, `You’ll be told when ${name} posts, adds to their story or goes live.`)}>Turn on for everything</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default ProfileBell;
