/*
 * Should the app keep asking the server for fresh data right now? Not while the tab is hidden, and not once nobody
 * has touched the screen for a few minutes. Each request wakes the database, and a database that never gets to sleep
 * uses up the plan's compute hours. Coming back (a tap, a key, a scroll) makes the next refresh happen straight away.
 */
const IDLE_AFTER_MS = 5 * 60_000;
let lastTouch = Date.now();

if (typeof window !== 'undefined') {
  const touch = () => { lastTouch = Date.now(); };
  for (const type of ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'] as const) window.addEventListener(type, touch, { passive: true, capture: true });
}

/** True when the tab is showing and someone used it in the last 5 minutes. */
export const pollAllowed = () => typeof document === 'undefined' || (document.visibilityState === 'visible' && Date.now() - lastTouch < IDLE_AFTER_MS);
