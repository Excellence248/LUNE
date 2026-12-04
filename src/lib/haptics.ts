/** A tiny tap on phones when something lands (a like, a follow, a save). Silent on desktops and for people who asked for less motion. */
export const tap = (ms = 8) => {
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate?.(ms);
  } catch { /* not supported */ }
};
