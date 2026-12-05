import { useState } from 'react';
import { ChevronDown, FileText, X } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { removeDraft, useDrafts } from '@/lib/drafts';
import { cn } from '@/lib/utils';

/** Posts you set aside, under the post box: tap one to carry on writing it, or remove it. */
const DraftsList = ({ userId, onUse }: { userId: string; onUse: (text: string) => void }) => {
  const drafts = useDrafts(userId);
  const [open, setOpen] = useState(false);
  if (!drafts.length) return null;

  return (
    <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-white/65 hover:text-white">
        <FileText size={14} className="text-lune-300" aria-hidden />
        {drafts.length} saved {drafts.length === 1 ? 'draft' : 'drafts'}
        <ChevronDown size={14} className={cn('ml-auto transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {drafts.map(draft => (
            <li key={draft.id} className="flex items-start gap-2 px-3 py-2">
              <button type="button" onClick={() => { onUse(draft.text); removeDraft(userId, draft.id); setOpen(false); }} className="min-w-0 flex-1 text-left" aria-label={`Continue writing: ${draft.text.slice(0, 60)}`}>
                <span className="block text-xs text-white/45">{formatDistanceToNowStrict(draft.at)} ago</span>
                <span className="block truncate text-sm text-white/80">{draft.text}</span>
              </button>
              <button type="button" onClick={() => removeDraft(userId, draft.id)} aria-label="Delete this draft" title="Delete" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-red-300"><X size={15} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default DraftsList;
