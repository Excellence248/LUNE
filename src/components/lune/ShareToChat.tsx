import { useEffect, useState } from 'react';
import { Check, Loader2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { displayNameOf } from '@/lib/names';
import { cn } from '@/lib/utils';
import { useSocial } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { showError, showSuccess } from '@/utils/toast';

export const postLink = (id: string) => `${window.location.origin}/post/${id}`;

/** The phone's share sheet where there is one; otherwise copies the post's link. */
export const sharePost = async (id: string, content = '') => {
  const url = postLink(id);
  if (navigator.share) {
    try { await navigator.share({ title: 'Lune', text: content.slice(0, 120), url }); } catch { /* closed the sheet */ }
    return;
  }
  try { await navigator.clipboard.writeText(url); showSuccess('Link copied'); } catch { showError('The link could not be copied.'); }
};

interface Person { id: string; username: string; display_name?: string; avatar_url?: string }
const MAX = 5;

/** Picks up to 5 people (your recent chats first, or anyone you search for) and sends them the post's link. */
const ShareToChat = ({ postId, onClose, title = 'Send in a chat', text: prefix = '', onSent, link }: {
  postId?: string; onClose: () => void; title?: string; text?: string; onSent?: (count: number) => void;
  /** Instead of sending a link: what to do for each chosen person (Forward uses this). */
  link?: (ids: string[]) => Promise<number>;
}) => {
  const { searchUsers } = useSocial();
  const { user } = useWallet();
  const [recent, setRecent] = useState<Person[] | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [chosen, setChosen] = useState<Person[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const term = query.trim().replace(/^@/, '');

  useEffect(() => {
    let active = true;
    api<{ items: { user_id: string; username: string; display_name: string; avatar_url: string }[] }>('/api/messages')
      .then(data => { if (active) setRecent(data.items.map(item => ({ id: item.user_id, username: item.username, display_name: item.display_name, avatar_url: item.avatar_url }))); })
      .catch(() => { if (active) setRecent([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!term) { setResults([]); return; }
    let active = true;
    const timer = setTimeout(() => {
      searchUsers(term).then(found => { if (active) setResults(found.filter(person => person.id !== user?.id) as Person[]); }).catch(() => undefined);
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [term, searchUsers, user?.id]);

  const toggle = (person: Person) => setChosen(previous => previous.some(p => p.id === person.id)
    ? previous.filter(p => p.id !== person.id)
    : previous.length >= MAX ? previous : [...previous, person]);

  const send = async () => {
    if (!chosen.length || sending) return;
    setSending(true);
    try {
      let count = 0;
      if (link) count = await link(chosen.map(person => person.id));
      else {
        const content = [prefix, note.trim(), postId ? postLink(postId) : ''].filter(Boolean).join('\n');
        const results = await Promise.allSettled(chosen.map(person => api(`/api/messages/${person.id}`, { method: 'POST', body: { content } })));
        count = results.filter(result => result.status === 'fulfilled').length;
        if (!count) throw (results[0] as PromiseRejectedResult).reason;
      }
      showSuccess(`Sent to ${count} ${count === 1 ? 'chat' : 'chats'}`);
      onSent?.(count);
      onClose();
    } catch (error) {
      showError(error instanceof Error ? error.message : 'It could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const list = term ? results : recent ?? [];
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md gap-3 p-4">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Choose up to {MAX} people.</DialogDescription>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden />
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search people" aria-label="Search people" maxLength={64} className="h-10 rounded-full pl-9" />
        </div>
        <ul aria-label={term ? 'People' : 'Recent chats'} className="max-h-72 space-y-0.5 overflow-y-auto">
          {!term && recent === null && <li className="flex items-center gap-2 px-2 py-3 text-sm text-white/50"><Loader2 className="h-4 w-4 animate-spin" />Loading chats…</li>}
          {list.length === 0 && (term || recent !== null) && <li className="px-2 py-3 text-sm text-white/45">{term ? `No one matches “${term}”.` : 'No chats yet. Search for someone above.'}</li>}
          {list.map(person => {
            const picked = chosen.some(p => p.id === person.id);
            return (
              <li key={person.id}>
                <button type="button" onClick={() => toggle(person)} aria-pressed={picked}
                  className={cn('flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors', picked ? 'bg-lune-500/20' : 'hover:bg-white/[0.06]')}>
                  <Avatar className="h-10 w-10"><AvatarImage src={person.avatar_url} /><AvatarFallback>{person.username[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{displayNameOf(person)}</span><span className="block truncate text-xs text-white/45">@{person.username}</span></span>
                  <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border', picked ? 'border-lune-300 bg-lune-500 text-snow' : 'border-white/25')}>{picked && <Check size={14} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {!link && <Input value={note} onChange={event => setNote(event.target.value)} placeholder="Add a message (optional)" aria-label="Add a message" maxLength={500} className="h-10 rounded-full" />}
        <Button onClick={() => void send()} disabled={!chosen.length || sending} className="rounded-full">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : chosen.length ? `Send to ${chosen.length}` : 'Choose someone'}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default ShareToChat;
