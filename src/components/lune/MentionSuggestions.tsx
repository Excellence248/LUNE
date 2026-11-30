import { useEffect, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { api } from '@/lib/api';
import { displayNameOf } from '@/lib/names';

interface Person { id: string; username: string; display_name?: string; avatar_url: string }

/** The "@name" being typed just before the cursor, if any. */
export const mentionAt = (text: string, caret: number) => {
  const match = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,30})$/.exec(text.slice(0, caret));
  return match ? { query: match[2], start: caret - match[2].length - 1 } : null;
};

/**
 * People matching the "@name" you are typing, shown above the box. Picking one fills in their username.
 * `text` and `caret` describe the box; `onPick` gets the new text and where the cursor should go.
 */
const MentionSuggestions = ({ text, caret, onPick }: { text: string; caret: number; onPick: (next: string, caret: number) => void }) => {
  const mention = mentionAt(text, caret);
  const query = mention?.query ?? '';
  const [people, setPeople] = useState<Person[]>([]);

  useEffect(() => {
    if (!query) { setPeople([]); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      api<Person[]>(`/api/profiles?q=${encodeURIComponent(query)}`).then(list => { if (active) setPeople(list.slice(0, 5)); }).catch(() => undefined);
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  if (!mention || !people.length) return null;
  const pick = (username: string) => {
    const before = text.slice(0, mention.start);
    const after = text.slice(caret);
    const inserted = `@${username} `;
    onPick(before + inserted + after, before.length + inserted.length);
  };
  return (
    <ul role="listbox" aria-label="People to mention" className="absolute bottom-full left-0 z-30 mb-1.5 w-full max-w-xs overflow-hidden rounded-2xl border border-white/10 bg-[#1b1530]/95 p-1 shadow-xl backdrop-blur-xl">
      {people.map(person => (
        <li key={person.id}>
          <button type="button" role="option" aria-selected={false} onMouseDown={event => { event.preventDefault(); pick(person.username); }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.06]">
            <Avatar className="h-7 w-7"><AvatarImage src={person.avatar_url} /><AvatarFallback className="bg-lune-900 text-[10px] text-lune-200">{displayNameOf(person)[0]?.toUpperCase()}</AvatarFallback></Avatar>
            <span className="min-w-0"><span className="block truncate text-sm font-semibold text-white">{displayNameOf(person)} <VerifiedBadge username={person.username} /></span><span className="block truncate text-xs text-white/40">@{person.username}</span></span>
          </button>
        </li>
      ))}
    </ul>
  );
};

export default MentionSuggestions;
