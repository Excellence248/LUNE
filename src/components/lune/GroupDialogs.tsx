import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, LogOut, Pencil, Plus, Search, Shield, UserMinus, UserPlus, Users } from 'lucide-react';
import ConfirmDialog, { type Confirm } from '@/components/lune/ConfirmDialog';
import VerifiedBadge from '@/components/lune/VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { displayNameOf } from '@/lib/names';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';

export interface GroupMember { id: string; username: string; display_name: string; avatar_url: string; role: 'admin' | 'member' }
export interface GroupSummary {
  id: string; name: string; member_count: number; last_kind: 'text' | 'image' | 'system'; last_sender_id: string; last_sender_name: string;
  last_at: string; last_content: string; unread: number;
}
interface Person { id: string; username: string; display_name: string | null; bio?: string | null; avatar_url: string | null }

/** A group's picture: a round violet badge. */
export const GroupAvatar = ({ size = 'h-12 w-12', className }: { size?: string; className?: string }) => (
  <span aria-hidden className={cn(size, 'flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-lune-400 to-lune-700 text-snow ring-1 ring-white/10', className)}>
    <Users className="h-[48%] w-[48%]" />
  </span>
);

/** Who you may add to a group: people you follow and people who follow you (the server enforces the same rule). */
const useConnections = (enabled: boolean) => {
  const { user } = useWallet();
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled || !user) return;
    let active = true;
    setLoading(true);
    setError('');
    Promise.all((['following', 'followers'] as const).map(kind =>
      api<{ items: Person[] }>(`/api/profiles/${encodeURIComponent(user.username)}/follows?kind=${kind}`).then(page => page.items)))
      .then(([following, followers]) => {
        if (!active) return;
        const seen = new Set<string>();
        setPeople([...following, ...followers].filter(person => !seen.has(person.id) && seen.add(person.id)));
      })
      .catch(() => { if (active) setError('Your people could not be loaded. Check your connection.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled, user?.id, user?.username]); // eslint-disable-line react-hooks/exhaustive-deps
  return { people, loading, error };
};

/** A searchable list with a tick box for each person. */
const PeoplePicker = ({ people, selected, onToggle, loading, error, empty }: {
  people: Person[]; selected: Set<string>; onToggle: (id: string) => void; loading: boolean; error: string; empty: string;
}) => {
  const [term, setTerm] = useState('');
  const shown = useMemo(() => {
    const needle = term.trim().replace(/^@/, '').toLowerCase();
    return needle ? people.filter(person => person.username.toLowerCase().includes(needle) || (person.display_name ?? '').toLowerCase().includes(needle)) : people;
  }, [people, term]);
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden />
        <Input value={term} onChange={event => setTerm(event.target.value)} placeholder="Search your people" aria-label="Search your people" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={64} className="h-10 pl-9" />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-xl border border-white/10">
        {loading && <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-white/55"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
        {error && <p role="alert" className="p-4 text-sm text-red-300">{error}</p>}
        {!loading && !error && !shown.length && <p className="px-4 py-8 text-center text-sm text-white/50">{people.length ? `No one matches “${term}”.` : empty}</p>}
        <ul className="divide-y divide-white/[0.06]">
          {shown.map(person => {
            const on = selected.has(person.id);
            return (
              <li key={person.id}>
                <button type="button" role="checkbox" aria-checked={on} onClick={() => onToggle(person.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.05]">
                  <Avatar className="h-9 w-9"><AvatarImage src={person.avatar_url ?? undefined} className="object-cover" /><AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 text-snow text-sm">{displayNameOf(person)[0]?.toUpperCase() || 'U'}</AvatarFallback></Avatar>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-white">{displayNameOf(person)}</span><span className="block truncate text-xs text-white/45">@{person.username}</span></span>
                  <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border', on ? 'border-lune-400 bg-lune-500 text-snow' : 'border-white/25')}>{on && <Check size={13} strokeWidth={3} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

const NO_ONE = 'Follow some people first: you can add people you follow and people who follow you.';

/** Start a group: a name and at least one person. */
export const NewGroupDialog = ({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) => {
  const { people, loading, error } = useConnections(open);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (!open) { setName(''); setSelected(new Set()); } }, [open]);
  const toggle = (id: string) => setSelected(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else if (next.size < 49) next.add(id); return next; });
  const create = async () => {
    if (creating || !name.trim() || !selected.size) return;
    setCreating(true);
    try {
      const { id } = await api<{ id: string }>('/api/groups', { method: 'POST', body: { name: name.trim(), members: [...selected] } });
      onCreated(id);
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : 'The group could not be created. Try again.');
    } finally { setCreating(false); }
  };
  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !creating) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-xl">New group</DialogTitle>
          <DialogDescription>Name it and choose who to add. Up to 50 people.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Input value={name} onChange={event => setName(event.target.value)} maxLength={50} placeholder="Group name" aria-label="Group name" autoFocus className="h-11" />
          <PeoplePicker people={people} selected={selected} onToggle={toggle} loading={loading} error={error} empty={NO_ONE} />
          <Button type="button" onClick={() => void create()} disabled={creating || !name.trim() || !selected.size} className="lune-btn h-11 w-full">
            {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            {selected.size ? `Create group with ${selected.size} ${selected.size === 1 ? 'person' : 'people'}` : 'Create group'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** A group's details: its name, its members, adding and removing people (admins), and leaving. */
export const GroupInfoDialog = ({ open, onClose, group, members, myId, onChanged, onLeft }: {
  open: boolean; onClose: () => void; group: { id: string; name: string; my_role: 'admin' | 'member' };
  members: GroupMember[]; myId: string; onChanged: () => void; onLeft: () => void;
}) => {
  const isAdmin = group.my_role === 'admin';
  const [mode, setMode] = useState<'info' | 'add'>('info');
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const connections = useConnections(open && mode === 'add');
  const memberIds = useMemo(() => new Set(members.map(member => member.id)), [members]);
  const candidates = useMemo(() => connections.people.filter(person => !memberIds.has(person.id)), [connections.people, memberIds]);
  useEffect(() => { if (!open) { setMode('info'); setRenaming(false); setSelected(new Set()); } }, [open]);
  useEffect(() => { setTitle(group.name); }, [group.name]);

  const rename = async () => {
    const next = title.trim();
    if (busy || !next || next === group.name) { setRenaming(false); return; }
    setBusy(true);
    try { await api(`/api/groups/${group.id}`, { method: 'PATCH', body: { name: next } }); setRenaming(false); onChanged(); }
    catch (cause) { showError(cause instanceof Error ? cause.message : 'The name could not be changed.'); }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (busy || !selected.size) return;
    setBusy(true);
    try {
      await api('/api/groups/' + group.id + '/members', { method: 'POST', body: { members: [...selected] } });
      showSuccess(selected.size === 1 ? 'Added to the group.' : `${selected.size} people added.`);
      setSelected(new Set());
      setMode('info');
      onChanged();
    } catch (cause) { showError(cause instanceof Error ? cause.message : 'They could not be added. Try again.'); }
    finally { setBusy(false); }
  };
  const askRemove = (member: GroupMember) => setConfirm({
    title: `Remove ${displayNameOf(member)}?`, description: 'They will no longer see this group or its messages.', action: 'Remove',
    run: async () => { await api(`/api/groups/${group.id}/members/${member.id}`, { method: 'DELETE' }); onChanged(); },
  });
  const askLeave = () => setConfirm({
    title: 'Leave this group?', description: 'You will stop getting its messages. Someone would have to add you back.', action: 'Leave',
    run: async () => { await api(`/api/groups/${group.id}/members/${myId}`, { method: 'DELETE' }); onClose(); onLeft(); },
  });

  return (
    <>
      <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
          {mode === 'info' ? (
            <>
              <DialogHeader className="items-center text-center">
                <GroupAvatar size="h-20 w-20" />
                {renaming ? (
                  <form className="flex w-full items-center gap-2" onSubmit={event => { event.preventDefault(); void rename(); }}>
                    <Input value={title} onChange={event => setTitle(event.target.value)} maxLength={50} autoFocus aria-label="Group name" className="h-10" />
                    <Button type="submit" size="sm" disabled={busy} className="lune-btn h-10 px-4">Save</Button>
                  </form>
                ) : (
                  <DialogTitle className="flex items-center gap-2 font-display text-xl">
                    {group.name}
                    {isAdmin && <button type="button" onClick={() => setRenaming(true)} aria-label="Rename the group" title="Rename" className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white"><Pencil size={15} /></button>}
                  </DialogTitle>
                )}
                <DialogDescription>{members.length} {members.length === 1 ? 'person' : 'people'}</DialogDescription>
              </DialogHeader>

              {isAdmin && members.length < 50 && (
                <Button type="button" variant="outline" onClick={() => setMode('add')} className="h-11 w-full rounded-full"><UserPlus className="mr-2 h-4 w-4" />Add people</Button>
              )}

              <ul aria-label="Members" className="divide-y divide-white/[0.06] rounded-xl border border-white/10">
                {members.map(member => (
                  <li key={member.id} className="flex items-center gap-3 px-3 py-2.5">
                    <Link to={`/profile/${encodeURIComponent(member.username)}`} onClick={onClose} className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar className="h-10 w-10"><AvatarImage src={member.avatar_url} className="object-cover" /><AvatarFallback className="bg-gradient-to-br from-lune-500 to-lune-800 text-snow">{displayNameOf(member)[0]?.toUpperCase() || 'U'}</AvatarFallback></Avatar>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 truncate text-sm font-semibold text-white">{member.id === myId ? 'You' : displayNameOf(member)}<VerifiedBadge username={member.username} /></span>
                        <span className="block truncate text-xs text-white/45">@{member.username}</span>
                      </span>
                    </Link>
                    {member.role === 'admin' && <span className="flex shrink-0 items-center gap-1 rounded-full border border-lune-400/40 px-2 py-0.5 text-[11px] font-semibold text-lune-300"><Shield size={11} />Admin</span>}
                    {isAdmin && member.id !== myId && (
                      <button type="button" onClick={() => askRemove(member)} aria-label={`Remove ${displayNameOf(member)}`} title="Remove" className="shrink-0 rounded-full p-2 text-white/45 hover:bg-red-500/10 hover:text-red-300"><UserMinus size={16} /></button>
                    )}
                  </li>
                ))}
              </ul>

              <Button type="button" variant="outline" onClick={askLeave} className="h-11 w-full rounded-full border-red-400/30 text-red-300 hover:bg-red-500/10 hover:text-red-200"><LogOut className="mr-2 h-4 w-4" />Leave group</Button>
            </>
          ) : (
            <>
              <DialogHeader className="text-left">
                <DialogTitle className="font-display text-xl">Add people</DialogTitle>
                <DialogDescription>People you follow and people who follow you.</DialogDescription>
              </DialogHeader>
              <PeoplePicker people={candidates} selected={selected}
                onToggle={id => setSelected(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else if (next.size + members.length < 50) next.add(id); return next; })}
                loading={connections.loading} error={connections.error} empty="Everyone you can add is already in the group." />
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setMode('info'); setSelected(new Set()); }} className="h-11 flex-1 rounded-full">Back</Button>
                <Button type="button" onClick={() => void add()} disabled={busy || !selected.size} className="lune-btn h-11 flex-1">
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}{selected.size ? `Add ${selected.size}` : 'Add'}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
};
