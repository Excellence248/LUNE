import { useCallback, useEffect, useRef, useState } from 'react';
import { pollAllowed } from '@/lib/activity';
import { createPortal } from 'react-dom';
import { formatDistanceToNowStrict } from 'date-fns';
import { Eye, Flag, ImagePlus, Loader2, Plus, SendHorizontal, Trash2, Type, X } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { api, uploadImage } from '@/lib/api';
import { PICTURE_TYPES, prepareImage, sized } from '@/lib/images';
import { displayNameOf } from '@/lib/names';
import { cn } from '@/lib/utils';
import { gesture } from '@/lib/gestures';
import { useWallet } from '@/context/WalletContext';
import ReportDialog from '@/components/lune/ReportDialog';
import type { ReportTarget } from '@/context/SocialContext';
import { showError, showSuccess } from '@/utils/toast';

/*
 * Stories, like WhatsApp Status and Facebook Stories: a picture or a line of text that the people who
 * follow you can watch for 24 hours. The row sits at the top of the home feed; tapping a circle plays
 * that person's stories full screen.
 */

interface Story { id: string; user_id: string; media_url: string | null; content: string; background: string; created_at: string; seen: boolean; view_count: number | null }
interface Group { user: { id: string; username: string; display_name: string; avatar_url: string }; stories: Story[]; all_seen: boolean }

const BACKGROUNDS: Record<string, string> = {
  violet: 'from-violet-600 via-purple-700 to-fuchsia-800',
  midnight: 'from-indigo-950 via-slate-900 to-black',
  rose: 'from-rose-500 via-pink-600 to-fuchsia-700',
  teal: 'from-teal-500 via-cyan-600 to-sky-800',
  amber: 'from-amber-400 via-orange-500 to-rose-600',
  slate: 'from-slate-600 via-slate-700 to-slate-900',
};
const TEXT_MS = 5000;
const PHOTO_MS = 6000;

const Ring = ({ group, size = 'h-16 w-16', seen }: { group: Group['user']; size?: string; seen: boolean }) => (
  <span className={cn('block rounded-full p-[2.5px]', seen ? 'bg-white/20' : 'bg-gradient-to-tr from-amber-300 via-fuchsia-500 to-lune-400')}>
    <span className="block rounded-full bg-background p-[2px]">
      <Avatar className={size}><AvatarImage src={sized(group.avatar_url, 128)} /><AvatarFallback className="bg-lune-900">{group.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
    </span>
  </span>
);

/** Plays a list of groups from `start`, story by story; tap the right side for next, the left for back, hold to pause. */
const StoryViewer = ({ groups, start, myId, onClose, onSeen, onDeleted }: {
  groups: Group[]; start: number; myId: string; onClose: () => void; onSeen: (id: string) => void; onDeleted: (id: string) => void;
}) => {
  const [groupIndex, setGroupIndex] = useState(start);
  const [storyIndex, setStoryIndex] = useState(() => Math.max(0, groups[start].stories.findIndex(story => !story.seen)));
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [viewers, setViewers] = useState<{ id: string; username: string; display_name: string; avatar_url: string; viewed_at: string }[] | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const group = groups[groupIndex];
  const story = group?.stories[storyIndex];
  const mine = group?.user.id === myId;
  const holding = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeStart = useRef<number | null>(null);
  const held = useRef(false);

  const next = useCallback(() => {
    setProgress(0);
    if (storyIndex + 1 < group.stories.length) setStoryIndex(storyIndex + 1);
    else if (groupIndex + 1 < groups.length) { setGroupIndex(groupIndex + 1); setStoryIndex(Math.max(0, groups[groupIndex + 1].stories.findIndex(s => !s.seen))); }
    else onClose();
  }, [storyIndex, groupIndex, group, groups, onClose]);
  const back = useCallback(() => {
    setProgress(0);
    if (storyIndex > 0) setStoryIndex(storyIndex - 1);
    else if (groupIndex > 0) { setGroupIndex(groupIndex - 1); setStoryIndex(groups[groupIndex - 1].stories.length - 1); }
  }, [storyIndex, groupIndex, groups]);

  // A new story: not loaded yet (pictures), and counted as seen once it shows.
  useEffect(() => { setLoaded(!story?.media_url); setReply(''); setViewers(null); }, [story?.id, story?.media_url]);
  useEffect(() => {
    if (!story || story.seen || mine) return;
    onSeen(story.id);
    void api(`/api/stories/${story.id}/view`, { method: 'POST', body: {} }).catch(() => undefined);
  }, [story, mine, onSeen]);

  // The progress bar runs while the story is on screen, loaded, and not held, typed into or showing viewers.
  const stopped = paused || !loaded || !!viewers || reply.length > 0 || sending || !!reporting;
  useEffect(() => {
    if (!story || stopped) return;
    const length = story.media_url ? PHOTO_MS : TEXT_MS;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const step = (now - last) / length;
      last = now;
      setProgress(value => {
        const advanced = value + step;
        if (advanced >= 1) { requestAnimationFrame(next); return 1; }
        return advanced;
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [story, stopped, next]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.tagName === 'INPUT') return;
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') next();
      if (event.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.documentElement.style.overflow = overflow; };
  }, [next, back, onClose]);

  if (!group || !story) return null;

  const sendReply = async () => {
    const text = reply.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const about = story.media_url ? `📷 ${story.content || 'Photo'}` : story.content;
      await api(`/api/messages/${group.user.id}`, { method: 'POST', body: { content: `↩ Replied to your story: “${about.slice(0, 120)}”\n${text}` } });
      setReply('');
      showSuccess('Reply sent');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Your reply could not be sent.');
    } finally { setSending(false); }
  };

  const remove = async () => {
    try {
      await api(`/api/stories/${story.id}`, { method: 'DELETE' });
      onDeleted(story.id);
      showSuccess('Story deleted');
      if (group.stories.length <= 1) onClose(); else if (storyIndex >= group.stories.length - 1) setStoryIndex(storyIndex - 1);
    } catch (error) {
      showError(error instanceof Error ? error.message : 'It could not be deleted.');
    }
  };

  const showViewers = async () => {
    try {
      const data = await api<{ items: NonNullable<typeof viewers> }>(`/api/stories/${story.id}/viewers`);
      setViewers(data.items);
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Viewers could not be loaded.');
    }
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${displayNameOf(group.user)}’s story`} className="kb-fit lune-dark fixed inset-0 z-[200] flex items-center justify-center bg-black">
      <div className="relative flex h-full w-full max-w-md flex-col overflow-hidden sm:h-[92vh] sm:rounded-2xl">
        {/* The story itself */}
        {story.media_url ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black">
            <img src={sized(story.media_url, 1280)} alt={story.content || 'Story picture'} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} className="max-h-full w-full object-contain" draggable={false} />
            {!loaded && <Loader2 className="absolute h-8 w-8 animate-spin text-white/70" aria-label="Loading" />}
            {story.content && <p className="absolute inset-x-0 bottom-24 mx-4 rounded-xl bg-black/55 px-3 py-2 text-center text-[15px] text-white">{story.content}</p>}
          </div>
        ) : (
          <div className={cn('absolute inset-0 flex items-center justify-center bg-gradient-to-br p-8', BACKGROUNDS[story.background] ?? BACKGROUNDS.violet)}>
            <p className="whitespace-pre-wrap break-words text-center font-display text-2xl font-semibold leading-snug text-white drop-shadow sm:text-3xl">{story.content}</p>
          </div>
        )}

        {/* Tap zones: back on the left third, next on the rest; holding anywhere pauses; swiping down closes.
            The hold and the swipe follow the gesture sensitivity setting. */}
        <div className="absolute inset-0 z-10 flex select-none [-webkit-touch-callout:none]" style={{ touchAction: 'none' }}
          onPointerDown={event => { held.current = false; swipeStart.current = event.clientY; holding.current = setTimeout(() => { held.current = true; setPaused(true); }, gesture(220)); }}
          onPointerMove={event => { if (swipeStart.current !== null && Math.abs(event.clientY - swipeStart.current) > 10 && holding.current) { clearTimeout(holding.current); holding.current = null; } }}
          onPointerUp={event => {
            if (holding.current) clearTimeout(holding.current);
            setPaused(false);
            const from = swipeStart.current;
            swipeStart.current = null;
            if (from !== null && event.clientY - from > gesture(90)) { held.current = true; onClose(); }
          }}
          onPointerLeave={() => { if (holding.current) clearTimeout(holding.current); setPaused(false); }}
          onContextMenu={event => event.preventDefault()}>
          <button type="button" aria-label="Previous story" className="h-full w-1/3" onClick={() => { if (!held.current) back(); }} />
          <button type="button" aria-label="Next story" className="h-full flex-1" onClick={() => { if (!held.current) next(); }} />
        </div>

        {/* Progress and author */}
        <div className="relative z-20 bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex gap-1" aria-hidden>
            {group.stories.map((item, index) => (
              <span key={item.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                <span className="block h-full bg-white" style={{ width: `${index < storyIndex ? 100 : index === storyIndex ? progress * 100 : 0}%` }} />
              </span>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2.5">
            <Avatar className="h-9 w-9"><AvatarImage src={sized(group.user.avatar_url, 128)} /><AvatarFallback>{group.user.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
            <p className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{mine ? 'Your story' : displayNameOf(group.user)} <span className="font-normal text-white/65">{formatDistanceToNowStrict(new Date(story.created_at))}</span></p>
            {!mine && <button type="button" onClick={() => setReporting({ type: 'story', id: story.id, label: `Story by @${group.user.username}` })} aria-label="Report this story" title="Report" className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/15"><Flag size={17} /></button>}
            {mine && <button type="button" onClick={() => void remove()} aria-label="Delete this story" className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/15"><Trash2 size={18} /></button>}
            <button type="button" onClick={onClose} aria-label="Close stories" className="flex h-9 w-9 items-center justify-center rounded-full text-white hover:bg-white/15"><X size={22} /></button>
          </div>
        </div>

        {reporting && <ReportDialog target={reporting} onClose={() => setReporting(null)} />}

        {/* Bottom: who watched (yours) or a reply that goes to their messages (theirs) */}
        <div className="relative z-20 mt-auto bg-gradient-to-t from-black/70 to-transparent kb-tight px-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-8">
          {mine ? (
            <button type="button" onClick={() => void showViewers()} className="mx-auto flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-medium text-white backdrop-blur hover:bg-white/25">
              <Eye size={16} />{story.view_count ?? 0} {story.view_count === 1 ? 'view' : 'views'}
            </button>
          ) : (
            <form onSubmit={event => { event.preventDefault(); void sendReply(); }} className="flex items-center gap-2">
              <input value={reply} onChange={event => setReply(event.target.value)} maxLength={1000} placeholder={`Reply to ${displayNameOf(group.user)}…`} aria-label="Reply to this story" enterKeyHint="send" autoComplete="off"
                className="h-11 min-w-0 flex-1 rounded-full border border-white/30 bg-black/30 px-4 text-[16px] text-white outline-none placeholder:text-white/60 focus:border-white/60" />
              {reply.trim() && <button type="submit" disabled={sending} aria-label="Send reply" className="flex h-11 w-11 items-center justify-center rounded-full bg-lune-500 text-snow disabled:opacity-60">{sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal size={19} />}</button>}
            </form>
          )}
        </div>

        {viewers && (
          <div className="absolute inset-x-0 bottom-0 z-30 max-h-[60%] overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#1b1530] p-4">
            <div className="mb-2 flex items-center justify-between"><p className="font-semibold text-white">Viewed by {viewers.length}</p><button type="button" onClick={() => setViewers(null)} aria-label="Close viewers" className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10"><X size={18} /></button></div>
            {!viewers.length && <p className="py-4 text-sm text-white/55">No one has watched this yet.</p>}
            <ul className="space-y-1">
              {viewers.map(person => (
                <li key={person.id} className="flex items-center gap-3 py-1.5">
                  <Avatar className="h-9 w-9"><AvatarImage src={sized(person.avatar_url, 128)} /><AvatarFallback>{person.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm text-white">{displayNameOf(person)}</span>
                  <span className="text-xs text-white/45">{formatDistanceToNowStrict(new Date(person.viewed_at))} ago</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

/** New story: a picture (with an optional caption) or text on a coloured background. */
const StoryComposer = ({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) => {
  const [mode, setMode] = useState<'text' | 'photo'>('text');
  const [text, setText] = useState('');
  const [background, setBackground] = useState('violet');
  const [picture, setPicture] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [posting, setPosting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!PICTURE_TYPES.includes(file.type)) return showError('Choose a JPG, PNG, WebP or GIF picture.');
    setPicture(file);
    setPreview(URL.createObjectURL(file));
    setMode('photo');
  };

  const share = async () => {
    if (posting || (mode === 'photo' ? !picture : !text.trim())) return;
    setPosting(true);
    try {
      const media = mode === 'photo' && picture ? await uploadImage(await prepareImage(picture)) : null;
      await api('/api/stories', { method: 'POST', body: { media_url: media, content: text.trim(), background } });
      showSuccess('Your story is up for 24 hours');
      onPosted();
      onClose();
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Your story could not be shared.');
    } finally { setPosting(false); }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-sm gap-3 p-4">
        <DialogTitle>New story</DialogTitle>
        <DialogDescription>Your followers can see it for 24 hours.</DialogDescription>
        <div role="tablist" aria-label="Story type" className="flex gap-1.5">
          <button type="button" role="tab" aria-selected={mode === 'text'} onClick={() => setMode('text')} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm', mode === 'text' ? 'bg-white/15 text-white' : 'text-white/55')}><Type size={14} />Text</button>
          <button type="button" role="tab" aria-selected={mode === 'photo'} onClick={() => (picture ? setMode('photo') : input.current?.click())} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm', mode === 'photo' ? 'bg-white/15 text-white' : 'text-white/55')}><ImagePlus size={14} />Photo</button>
          <input ref={input} type="file" accept={PICTURE_TYPES.join(',')} onChange={pick} className="hidden" aria-label="Choose a picture" />
        </div>
        {mode === 'photo' && preview ? (
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <img src={preview} alt="Story picture" className="max-h-72 w-full object-contain" />
            <button type="button" onClick={() => input.current?.click()} className="absolute right-2 top-2 rounded-full bg-black/60 px-3 py-1 text-xs text-white">Change</button>
          </div>
        ) : (
          <div className={cn('kb-short flex aspect-[4/5] items-center justify-center rounded-2xl bg-gradient-to-br p-5', BACKGROUNDS[background])}>
            <textarea value={text} onChange={event => setText(event.target.value)} maxLength={700} autoFocus placeholder="Type a status" aria-label="Story text"
              className="h-full w-full resize-none bg-transparent text-center font-display text-xl font-semibold leading-snug text-white outline-none placeholder:text-white/60 [align-content:center]" />
          </div>
        )}
        {mode === 'photo' && preview
          ? <input value={text} onChange={event => setText(event.target.value)} maxLength={700} placeholder="Add a caption (optional)" aria-label="Caption" className="h-10 rounded-full border border-white/10 bg-transparent px-4 text-[16px] text-white outline-none placeholder:text-white/40" />
          : (
            <div className="flex gap-2" role="radiogroup" aria-label="Background">
              {Object.entries(BACKGROUNDS).map(([key, classes]) => (
                <button key={key} type="button" role="radio" aria-checked={background === key} aria-label={key} onClick={() => setBackground(key)}
                  className={cn('h-8 w-8 rounded-full bg-gradient-to-br', classes, background === key ? 'ring-2 ring-white ring-offset-2 ring-offset-background' : 'opacity-80')} />
              ))}
            </div>
          )}
        <Button onClick={() => void share()} disabled={posting || (mode === 'photo' ? !picture : !text.trim())} className="rounded-full">
          {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Share story'}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

/** The row of story circles at the top of the home feed. Hidden until stories are set up on the server. */
const StoriesBar = () => {
  const { user } = useWallet();
  const [groups, setGroups] = useState<Group[]>([]);
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);

  const load = useCallback(() => {
    api<{ available: boolean; groups: Group[] }>('/api/stories').then(data => { setAvailable(data.available); setGroups(data.groups); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!user) return;
    load();
    const timer = setInterval(() => { if (pollAllowed()) load(); }, 180_000);
    return () => clearInterval(timer);
  }, [user, load]);

  const markSeen = useCallback((id: string) => setGroups(previous => previous.map(group => {
    if (!group.stories.some(story => story.id === id)) return group;
    const stories = group.stories.map(story => (story.id === id ? { ...story, seen: true } : story));
    return { ...group, stories, all_seen: stories.every(story => story.seen) };
  })), []);
  const dropStory = useCallback((id: string) => setGroups(previous => previous
    .map(group => ({ ...group, stories: group.stories.filter(story => story.id !== id) }))
    .filter(group => group.stories.length)), []);

  if (!user || !available) return null;
  const mineIndex = groups.findIndex(group => group.user.id === user.id);
  const me = { id: user.id, username: user.username || 'you', display_name: user.displayName, avatar_url: user.avatar };

  return (
    <div className="border-b border-white/[0.06] px-3 py-3 md:px-5">
      <ul aria-label="Stories" data-no-tab-swipe className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none]">
        <li className="shrink-0">
          <div className="relative flex w-[4.6rem] flex-col items-center gap-1">
            <button type="button" onClick={() => (mineIndex >= 0 ? setOpen(mineIndex) : setComposing(true))} aria-label={mineIndex >= 0 ? 'Watch your story' : 'Add a story'} className="rounded-full">
              <Ring group={me} seen={mineIndex < 0 || groups[mineIndex].all_seen} />
            </button>
            <button type="button" onClick={() => setComposing(true)} aria-label="Add a story" className="absolute right-1 top-[2.9rem] flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-lune-500 text-snow"><Plus size={14} strokeWidth={3} /></button>
            <span className="w-full truncate text-center text-[11.5px] text-white/70">Your story</span>
          </div>
        </li>
        {groups.map((group, index) => group.user.id === user.id ? null : (
          <li key={group.user.id} className="shrink-0">
            <button type="button" onClick={() => setOpen(index)} aria-label={`${displayNameOf(group.user)}’s story${group.all_seen ? '' : ', new'}`} className="flex w-[4.6rem] flex-col items-center gap-1">
              <Ring group={group.user} seen={group.all_seen} />
              <span className={cn('w-full truncate text-center text-[11.5px]', group.all_seen ? 'text-white/50' : 'font-medium text-white/85')}>{displayNameOf(group.user)}</span>
            </button>
          </li>
        ))}
      </ul>
      {open !== null && groups[open] && <StoryViewer groups={groups} start={open} myId={user.id} onClose={() => { setOpen(null); load(); }} onSeen={markSeen} onDeleted={dropStory} />}
      {composing && <StoryComposer onClose={() => setComposing(false)} onPosted={load} />}
    </div>
  );
};

export default StoriesBar;
