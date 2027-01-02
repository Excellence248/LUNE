import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isTyping } from '@/lib/keyboard';

/** Opens the post box from anywhere (BottomNav listens). */
export const COMPOSE = 'lune:compose';
const PLACES: Record<string, [string, string]> = {
  h: ['/', 'Home'], m: ['/messages', 'Messages'], a: ['/notifications', 'Activity'], p: ['/profile', 'Your profile'], s: ['/spaces', 'Spaces'], r: ['/articles', 'Articles'], ',': ['/settings', 'Settings'],
};
const LIST: [string, [string[], string][]][] = [
  ['Anywhere', [[['/'], 'Search'], [['N'], 'Write a post'], [['?'], 'Show this list'], [['Esc'], 'Close, or leave a text box']]],
  ['In a feed', [[['J'], 'Next post'], [['K'], 'Previous post'], [['L'], 'Like'], [['R'], 'Open replies'], [['Enter'], 'Open the post']]],
  ['Go to', Object.entries(PLACES).map(([key, [, name]]) => [['G', key.toUpperCase()], name])],
  ['While writing', [[['Ctrl or ⌘', 'Enter'], 'Post'], [['Enter'], 'Send a chat message'], [['Shift', 'Enter'], 'New line in a chat']]],
];

const posts = () => [...document.querySelectorAll<HTMLElement>('main article')].filter(el => el.offsetParent !== null);

/** Keys for people on a laptop, or an iPad with a keyboard. They do nothing while you type or a pop-up is open. */
const Shortcuts = () => {
  const navigate = useNavigate();
  const [help, setHelp] = useState(false);
  const going = useRef(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      const at = document.activeElement;
      const popup = document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
      if (event.key === 'Escape') { if (!popup && isTyping(at)) at.blur(); return; }
      if (popup || at?.matches('input, textarea, select, [contenteditable="true"]')) return;
      const key = event.key.toLowerCase();
      const done = () => event.preventDefault();

      if (Date.now() - going.current < 1200) {
        going.current = 0;
        if (PLACES[key]) { done(); navigate(PLACES[key][0]); return; }
      }
      if (key === 'g') { going.current = Date.now(); return; }
      if (key === '?') { done(); setHelp(true); return; }
      if (key === 'n') { done(); window.dispatchEvent(new Event(COMPOSE)); return; }
      if (key === '/') {
        done();
        const box = document.querySelector<HTMLInputElement>('main input[aria-label="Search"]');
        if (box) { box.focus(); box.select(); } else navigate('/search');
        return;
      }
      const list = posts(), here = at?.closest<HTMLElement>('main article') ?? null;
      if (key === 'j' || key === 'k') {
        if (!list.length) return;
        done();
        // Starts from the post you are on, or else the first one on screen.
        const index = here ? list.indexOf(here) + (key === 'j' ? 1 : -1) : list.findIndex(el => el.getBoundingClientRect().bottom > 120);
        const next = list[Math.max(0, Math.min(list.length - 1, index))];
        next.tabIndex = -1;
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      } else if (here && at === here) {
        if (key === 'l') { done(); here.querySelector<HTMLElement>('[data-key="like"]')?.click(); }
        else if (key === 'r') { done(); here.querySelector<HTMLElement>('[data-key="reply"]')?.click(); }
        else if (key === 'enter') { done(); here.querySelector<HTMLElement>('a[href^="/post/"], a[href^="/articles/"]')?.click(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  return (
    <Dialog open={help} onOpenChange={setHelp}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Keyboard shortcuts</DialogTitle><DialogDescription>For a laptop, or a tablet with a keyboard.</DialogDescription></DialogHeader>
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {LIST.map(([name, keys]) => (
            <section key={name}>
              <h3 className="mb-2 text-sm font-semibold text-white/60">{name}</h3>
              <dl className="space-y-2">
                {keys.map(([combo, what]) => (
                  <div key={what} className="flex items-center justify-between gap-4 text-sm">
                    <dt className="order-2 flex shrink-0 gap-1">{combo.map(key => <kbd key={key} className="min-w-[1.75rem] rounded-lg border border-white/15 bg-white/[0.07] px-2 py-1 text-center font-sans text-xs font-semibold">{key}</kbd>)}</dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default Shortcuts;
