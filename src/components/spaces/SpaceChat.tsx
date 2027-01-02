import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, MessageCircle, X } from 'lucide-react';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { cn } from '@/lib/utils';
import type { ChatLine, SpaceMember } from '@/lib/spaces/useSpaceRoom';
import SpaceAvatar from './SpaceAvatar';

interface Props {
  lines: ChatLine[];
  me: string;
  members: SpaceMember[];
  /** The host turned chat off. Hosts and co-hosts can still write. */
  closed: boolean;
  canModerate: boolean;
  onSend: (text: string) => void;
  onRemove: (id: string) => void;
  onPerson: (id: string) => void;
}

/** The space's live chat. It stays at the newest line unless you have scrolled up to read. */
const SpaceChat = ({ lines, me, members, closed, canModerate, onSend, onRemove, onPerson }: Props) => {
  const [text, setText] = useState('');
  const [behind, setBehind] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const atEnd = useRef(true);
  const toEnd = () => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; setBehind(false); atEnd.current = true; };

  const last = lines[lines.length - 1];
  useLayoutEffect(() => { if (atEnd.current || last?.from === me) toEnd(); else setBehind(true); }, [last?.id, me]);
  useEffect(() => { toEnd(); }, []);
  // The keyboard opening makes the list shorter: stay on the newest line.
  useEffect(() => { const el = list.current; if (!el) return; const watch = new ResizeObserver(() => { if (atEnd.current) toEnd(); }); watch.observe(el); return () => watch.disconnect(); }, []);

  const send = (event: FormEvent) => {
    event.preventDefault();
    const line = text.trim();
    if (!line) return;
    onSend(line);
    setText('');
  };
  const hosts = new Map(members.flatMap(m => (m.role === 'host' ? [[m.id, 'Host']] : m.cohost ? [[m.id, 'Co-host']] : [])) as [string, string][]);
  const locked = closed && !canModerate;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ul ref={list} aria-label="Chat" aria-live="polite" onScroll={() => { const el = list.current; if (!el) return; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; if (atEnd.current) setBehind(false); }}
        className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 py-4">
        {lines.length === 0 && (
          <li className="m-auto flex flex-col items-center gap-2 text-center text-sm text-white/45"><MessageCircle size={22} />{locked ? 'The host turned chat off.' : 'Say hello. Everyone here can see it.'}</li>
        )}
        {lines.map(line => (
          <li key={line.id} className={cn('group flex items-start gap-2.5', line.sending && 'opacity-60')}>
            <button type="button" onClick={() => onPerson(line.from)} aria-label={`About ${line.display || line.name}`} className="shrink-0"><SpaceAvatar name={line.name} src={line.avatar} className="h-8 w-8 text-xs" /></button>
            <div className="min-w-0 flex-1 text-sm">
              <p className="flex items-center gap-1 text-xs text-white/55">
                <span className="truncate font-semibold text-white/80">{line.from === me ? 'You' : line.display || line.name}</span><VerifiedBadge username={line.name} />
                {hosts.has(line.from) && <span className="shrink-0 rounded-full bg-lune-500/25 px-1.5 text-[10px] font-semibold text-lune-200">{hosts.get(line.from)}</span>}
              </p>
              <p className="whitespace-pre-wrap break-words leading-snug text-white/90">{line.text}</p>
            </div>
            {canModerate && !line.sending && (
              <button type="button" onClick={() => onRemove(line.id)} aria-label={`Remove this message from ${line.name}`} title="Remove for everyone"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/35 transition-opacity hover:bg-white/10 hover:text-red-300 focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"><X size={14} /></button>
            )}
          </li>
        ))}
      </ul>
      {behind && <button type="button" onClick={toEnd} className="glass absolute bottom-20 left-1/2 flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"><ArrowDown size={14} />New messages</button>}
      {locked && lines.length > 0 && <p className="px-4 pb-4 text-center text-xs text-white/45">The host turned chat off.</p>}
      {!locked && (
        <form onSubmit={send} data-keep-keyboard className="flex items-center gap-2 p-3 pt-1">
          <input value={text} onChange={event => setText(event.target.value)} maxLength={300} placeholder="Say something" aria-label="Chat message" autoComplete="off" enterKeyHint="send"
            className="h-11 min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm text-white outline-none placeholder:text-white/40 focus:border-lune-400/50" />
          <button type="submit" disabled={!text.trim()} aria-label="Send" className="glass-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-opacity disabled:opacity-40"><ArrowUp size={18} /></button>
        </form>
      )}
    </div>
  );
};

export default SpaceChat;
