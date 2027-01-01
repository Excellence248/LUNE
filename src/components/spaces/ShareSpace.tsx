import { useState } from 'react';
import { Link2, Loader2, MessageCircle, Send, Share2 } from 'lucide-react';
import ShareToChat from '@/components/lune/ShareToChat';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useSocial } from '@/context/SocialContext';
import { copyText, shareLink } from '@/lib/clipboard';
import { spaceLink } from '@/lib/spaces/format';
import { showError, showSuccess } from '@/utils/toast';

/** Invite people: post it to your feed, send it in a chat, copy the link, or use the phone's share sheet. */
const ShareSpace = ({ id, title, live, onClose }: { id: string; title: string; live: boolean; onClose: () => void }) => {
  const { publish } = useSocial();
  const url = spaceLink(id);
  const [text, setText] = useState(live ? `Live now: ${title}. Come and listen!` : `Coming up: ${title}. Set a reminder!`);
  const [chats, setChats] = useState(false);
  const [posting, setPosting] = useState(false);

  const post = async () => {
    setPosting(true);
    try {
      await publish([{ content: `${text.trim()}\n${url}`.trim(), images: [] }]);
      showSuccess('Posted to your feed');
      onClose();
    } catch (error) {
      showError(error instanceof Error ? error.message : 'It could not be posted.');
      setPosting(false);
    }
  };
  const copy = async () => { if (await copyText(url)) showSuccess('Link copied'); else showError('The link could not be copied.'); };
  const more = async () => { if (!(await shareLink(title, url))) await copy(); };

  if (chats) return <ShareToChat title="Invite to this space" text={`${live ? 'Join me in this space' : 'Join my next space'}: ${title}\n${url}`} onClose={onClose} />;
  const ways = [{ icon: MessageCircle, label: 'Send in chat', run: () => setChats(true) }, { icon: Link2, label: 'Copy link', run: () => void copy() }, { icon: Share2, label: 'More', run: () => void more() }];
  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent side="bottom" className="p-5 sm:p-6" onOpenAutoFocus={event => event.preventDefault()}>
        <SheetTitle>Invite people</SheetTitle>
        <SheetDescription className="mt-1 truncate pr-10">{title}</SheetDescription>
        <div className="mt-5 grid grid-cols-3 gap-2">
          {ways.map(way => (
            <button key={way.label} type="button" onClick={way.run} className="flex flex-col items-center gap-2 rounded-2xl bg-white/[0.05] py-4 text-xs font-medium text-white/80 transition-colors hover:bg-white/10">
              <way.icon size={20} className="text-lune-300" />{way.label}
            </button>
          ))}
        </div>
        <label htmlFor="space-post" className="mb-2 mt-5 block text-sm font-medium">Post it to your feed</label>
        <Textarea id="space-post" rows={2} maxLength={500} value={text} onChange={event => setText(event.target.value)} className="resize-none rounded-2xl" />
        <p className="mt-1.5 text-xs text-white/45">The link is added for you.</p>
        <Button onClick={() => void post()} disabled={posting} className="glass-accent mt-4 h-11 w-full rounded-full">{posting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Post</Button>
      </SheetContent>
    </Sheet>
  );
};

export default ShareSpace;
