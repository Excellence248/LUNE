import { useEffect, useMemo, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { gesture } from '@/lib/gestures';

export type PostReaction = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

/** Lune's like is a heart, so the six reactions start from it. */
export const REACTIONS: { kind: PostReaction; emoji: string; label: string }[] = [
  { kind: 'like', emoji: '💜', label: 'Like' },
  { kind: 'love', emoji: '😍', label: 'Love' },
  { kind: 'haha', emoji: '😂', label: 'Haha' },
  { kind: 'wow', emoji: '😮', label: 'Wow' },
  { kind: 'sad', emoji: '😢', label: 'Sad' },
  { kind: 'angry', emoji: '😡', label: 'Angry' },
];
const byKind = Object.fromEntries(REACTIONS.map(reaction => [reaction.kind, reaction])) as Record<PostReaction, (typeof REACTIONS)[number]>;
const HOLD_MS = 420;

interface Props {
  likes: { user_id: string; kind?: PostReaction }[];
  mine: PostReaction | null;
  disabled?: boolean;
  signedIn: boolean;
  onReact: (kind: PostReaction | null) => void;
}

/**
 * The like button, with Facebook-style reactions: tap to like (or take your reaction back); hold it on a
 * phone, hover it with a mouse, or press ↑ on the keyboard for Love, Haha, Wow, Sad and Angry. The most
 * used reactions show beside the count.
 */
const ReactionButton = ({ likes, mine, disabled, signedIn, onReact }: Props) => {
  const [open, setOpen] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opened = useRef(false);
  const clear = () => { if (hold.current) clearTimeout(hold.current); if (hover.current) clearTimeout(hover.current); hold.current = hover.current = null; };
  useEffect(() => clear, []);

  const top = useMemo(() => {
    const counts = new Map<PostReaction, number>();
    for (const like of likes) counts.set(like.kind ?? 'like', (counts.get(like.kind ?? 'like') ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([kind]) => byKind[kind].emoji);
  }, [likes]);
  const pick = (kind: PostReaction | null) => { setOpen(false); onReact(kind); };
  const current = mine ? byKind[mine] : null;
  // Beside the count: the most used reactions, unless that would only repeat the heart or your own emoji.
  const showTop = top.length > 1 || (top.length === 1 && top[0] !== byKind.like.emoji && top[0] !== current?.emoji);
  const label = !signedIn ? 'Log in to react' : current ? `Your reaction: ${current.label}. Tap to remove` : 'Like (hold for more reactions)';

  return (
    <div className="relative" onMouseLeave={() => { if (hover.current) clearTimeout(hover.current); hover.current = setTimeout(() => setOpen(false), 350); }}>
      <button
        type="button"
        disabled={disabled}
        title={label}
        aria-label={label}
        aria-pressed={!!mine}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerDown={event => {
          if (event.pointerType === 'mouse') return;
          opened.current = false;
          hold.current = setTimeout(() => { opened.current = true; navigator.vibrate?.(12); setOpen(true); }, gesture(HOLD_MS));
        }}
        onPointerUp={() => { if (hold.current) clearTimeout(hold.current); }}
        onPointerCancel={() => { if (hold.current) clearTimeout(hold.current); }}
        onMouseEnter={() => { if (hover.current) clearTimeout(hover.current); if (!disabled) hover.current = setTimeout(() => setOpen(true), 550); }}
        onContextMenu={event => { if (opened.current) event.preventDefault(); }}
        onKeyDown={event => { if (event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); } if (event.key === 'Escape') setOpen(false); }}
        onClick={() => {
          // The hold that opened the picker ends in a click: don't also like.
          if (opened.current) { opened.current = false; return; }
          pick(mine ? null : 'like');
        }}
        className={cn('group/btn flex items-center gap-1 transition-colors disabled:opacity-40 disabled:pointer-events-none select-none [-webkit-touch-callout:none]', mine ? 'text-pink-400' : 'text-white/40 group-hover/btn:text-pink-400 hover:text-pink-400')}
      >
        <span className={cn('h-10 w-10 sm:h-8 sm:w-8 rounded-full flex items-center justify-center transition-colors', mine ? 'bg-pink-400/10' : 'group-hover/btn:bg-pink-400/10')}>
          {current && current.kind !== 'like'
            ? <span className="text-[19px] leading-none lune-pop" aria-hidden>{current.emoji}</span>
            : <Heart size={17} strokeWidth={1.9} className={cn(mine && 'fill-current lune-pop')} />}
        </span>
        {showTop && <span aria-hidden className="-ml-1 flex text-[12px] leading-none">{top.map(emoji => <span key={emoji} className="-mr-0.5">{emoji}</span>)}</span>}
        <span className="text-xs font-medium tabular-nums min-w-[1ch]">{likes.length > 0 ? likes.length : ''}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={() => setOpen(false)} />
          <div role="menu" aria-label="Reactions" onMouseEnter={() => { if (hover.current) clearTimeout(hover.current); }}
            className="absolute bottom-full left-0 z-50 mb-1 flex gap-0.5 rounded-full border border-white/10 bg-[#1b1530]/95 px-1.5 py-1 shadow-xl backdrop-blur-xl animate-in fade-in zoom-in-95">
            {REACTIONS.map(reaction => (
              <button key={reaction.kind} type="button" role="menuitem" aria-label={reaction.label} title={reaction.label}
                onClick={() => pick(mine === reaction.kind ? null : reaction.kind)}
                className={cn('flex h-10 w-10 items-center justify-center rounded-full text-[24px] transition-transform hover:-translate-y-1 hover:scale-125 active:scale-95', mine === reaction.kind && 'bg-white/15')}>
                {reaction.emoji}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default ReactionButton;
