import { androidApp } from './androidApp';

/*
 * Copying and sharing that also work inside the Lune Android app. There the site runs in the app's
 * own browser view, which refuses navigator.clipboard and has no navigator.share. Newer apps copy and
 * share natively through window.LuneAndroid; older ones fall back to the browser's older copy
 * command, which the view still allows during a tap.
 */

/** Copies text. Returns whether it worked. */
export const copyText = async (text: string): Promise<boolean> => {
  const app = androidApp();
  if (app?.copyText) {
    try { app.copyText(text); return true; } catch { /* fall through to the older copy */ }
  }
  // Inside an older app, skip the clipboard API: it is refused, and waiting on it can use up the tap.
  if (!app && navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  }
  return copyWithCommand(text);
};

/** The pre-clipboard-API way: select the text in a hidden, read-only box and run the copy command. */
const copyWithCommand = (text: string): boolean => {
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', ''); // no keyboard pops up
  box.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  const focused = document.activeElement as HTMLElement | null;
  document.body.appendChild(box);
  box.select();
  box.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  box.remove();
  focused?.focus?.({ preventScroll: true });
  return copied;
};

/**
 * Opens the phone's share sheet: the Android app's own, or the browser's. Returns false when
 * neither exists (a desktop browser), so the caller can copy the link instead.
 */
export const shareLink = async (text: string, url: string): Promise<boolean> => {
  const app = androidApp();
  if (app?.share) {
    try { app.share(text, url); return true; } catch { /* fall through */ }
  }
  if (navigator.share) {
    try { await navigator.share({ title: 'Lune', text, url }); } catch { /* closed the sheet */ }
    return true;
  }
  return false;
};
