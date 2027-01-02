/*
 * Makes room for a phone's on-screen keyboard, everywhere in the app.
 *
 * iPhones slide the keyboard over the page without telling the layout, so anything fixed to the middle or the bottom of
 * the screen ends up behind it. While the keyboard is up, <html> carries data-keyboard and these sizes, and globals.css
 * moves pop-ups, sheets and toolbars with them:
 *   --seen-top, --seen-height   the part of the screen that can be seen
 *   --keyboard                  how much of the bottom is covered
 */
const TYPES = new Set(['text', 'search', 'email', 'password', 'url', 'tel', 'number']);
const root = document.documentElement;
const touch = () => window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

/** A box that brings the keyboard up. */
export const isTyping = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
  (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TYPES.has(el.type))) && !el.readOnly && !el.disabled;

let probe: HTMLElement | null = null;
const tallest = new Map<number, number>(); // by screen width, so turning the phone starts again
let open = false;

/** Where the cursor is in a tall text box, measured in an invisible copy of it. */
const caretIn = (box: HTMLTextAreaElement) => {
  const style = getComputedStyle(box), rect = box.getBoundingClientRect();
  const copy = document.createElement('div');
  for (const key of ['font', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'textIndent', 'wordSpacing', 'tabSize'] as const) copy.style[key] = style[key];
  copy.style.cssText += `;position:fixed;left:0;top:0;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;width:${rect.width}px`;
  copy.textContent = box.value.slice(0, box.selectionEnd);
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  copy.append(mark);
  document.body.append(copy);
  const at = mark.offsetTop, line = mark.offsetHeight;
  copy.remove();
  return { top: rect.top + at - box.scrollTop, bottom: rect.top + at + line - box.scrollTop };
};

/** Scrolls what you are typing in to where you can see it, and leaves it alone if you already can. */
const reveal = () => {
  const el = document.activeElement, seen = window.visualViewport;
  if (!open || !seen || !isTyping(el)) return;
  const rect = el.getBoundingClientRect();
  const tall = el instanceof HTMLTextAreaElement && rect.height > seen.height * 0.5;
  const spot = tall ? caretIn(el) : rect;
  const inBox = el.closest('[role="dialog"], .kb-fit');
  const top = seen.offsetTop + (inBox ? 8 : 72);
  // The formatting bar of the article editor sits right above the keyboard.
  const bottom = seen.offsetTop + seen.height - (document.querySelector('.kb-dock') && !inBox ? 72 : 12);
  if (spot.top >= top && spot.bottom <= bottom) return;
  if (!tall) { el.scrollIntoView({ block: 'center', behavior: 'instant' }); return; }
  const by = spot.bottom > bottom ? spot.bottom - bottom : spot.top - top;
  const scroller = el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== 'hidden' ? el : null;
  (scroller ?? window).scrollBy({ top: by, behavior: 'instant' });
};

/** Once straight away, and again when pop-ups have finished moving (they take 0.2 s). */
const revealSoon = () => { setTimeout(reveal, 60); setTimeout(reveal, 300); };

const measure = () => {
  const seen = window.visualViewport;
  if (!seen) return;
  if (seen.scale > 1.05) return; // pinched in to look at something
  const typing = isTyping(document.activeElement);
  const width = Math.round(seen.width);
  if (!typing) tallest.set(width, Math.max(seen.height, open ? tallest.get(width) ?? 0 : 0));
  const full = tallest.get(width) ?? Math.max(seen.height, window.innerHeight);
  const covered = Math.max(0, Math.round((probe?.getBoundingClientRect().bottom ?? window.innerHeight) - seen.offsetTop - seen.height));
  const now = typing && touch() && (covered > 80 || seen.height < full - 120);
  if (now) {
    root.style.setProperty('--seen-top', `${Math.round(seen.offsetTop)}px`);
    root.style.setProperty('--seen-height', `${Math.round(seen.height)}px`);
    root.style.setProperty('--keyboard', `${covered}px`);
  }
  if (now === open) return;
  open = now;
  root.toggleAttribute('data-keyboard', now);
  if (now) revealSoon();
  // Home-screen apps on iPhone can stay pushed up after the keyboard has gone.
  else if (seen.offsetTop > 0) window.scrollTo(window.scrollX, window.scrollY);
};

/** The boxes a person goes through in a form, in order. */
const boxes = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].filter(el => isTyping(el) && el.offsetParent !== null);

/** Labels the keyboard's Enter key after what it will do. */
const labelEnter = (el: HTMLInputElement | HTMLTextAreaElement) => {
  if (el instanceof HTMLTextAreaElement || (el.enterKeyHint && !el.dataset.enter)) return;
  const all = el.form ? boxes(el.form) : [];
  const search = el.type === 'search' || el.getAttribute('role') === 'combobox' || /^(search|find)\b/i.test(el.placeholder);
  const next = all.indexOf(el) >= 0 && all.indexOf(el) < all.length - 1;
  el.dataset.enter = el.enterKeyHint = search ? 'search' : next ? 'next' : el.form ? 'go' : 'done';
};

export const watchKeyboard = () => {
  const seen = window.visualViewport;
  if (!seen) return;
  const start = () => {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;bottom:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none';
    document.body.append(probe);
    measure();
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });

  let frame = 0;
  const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
  seen.addEventListener('resize', soon);
  seen.addEventListener('scroll', soon);
  window.addEventListener('resize', soon);

  document.addEventListener('focusin', event => {
    if (!isTyping(event.target as Element)) return;
    labelEnter(event.target as HTMLInputElement);
    soon();
    // The keyboard is already up (moving from one box to the next): nothing will resize, so look now.
    if (open) revealSoon();
  });
  // A moment's grace: going from one box to another must not make everything jump down and up.
  document.addEventListener('focusout', () => setTimeout(soon, 120));
  document.addEventListener('input', event => { if (open && event.target instanceof HTMLTextAreaElement) requestAnimationFrame(reveal); });

  window.addEventListener('keydown', event => {
    const el = event.target as HTMLElement;
    if (!open || event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || !(el instanceof HTMLInputElement)) return;
    if (el.dataset.enter === 'next' && el.form) {
      const all = boxes(el.form), next = all[all.indexOf(el) + 1];
      if (next) { event.preventDefault(); next.focus(); }
    } else if (el.dataset.enter === 'done') el.blur();
    else if (el.dataset.enter === 'search') setTimeout(() => el.blur(), 0); // show the results, not the keyboard
  });

  // Buttons that belong to the box (send, emoji, formatting) leave the keyboard up.
  document.addEventListener('mousedown', event => {
    if (isTyping(document.activeElement) && (event.target as Element).closest?.('[data-keep-keyboard] button, button[data-keep-keyboard]')) event.preventDefault();
  });

  // A tap on nothing in particular puts the keyboard away, as in other phone apps.
  let tap: { x: number; y: number; at: number } | null = null;
  document.addEventListener('pointerdown', event => { tap = open && event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY, at: event.timeStamp } : null; }, true);
  document.addEventListener('pointerup', event => {
    const from = tap;
    tap = null;
    if (!from || !open || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8 || event.timeStamp - from.at > 350) return;
    if ((event.target as Element).closest?.('input, textarea, select, button, a, label, summary, [contenteditable], [role="button"], [role="option"], [role="menuitem"], [role="tab"], [role="toolbar"], [data-keep-keyboard]')) return;
    const el = document.activeElement;
    if (isTyping(el)) el.blur();
  }, true);
};
