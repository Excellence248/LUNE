import { useSyncExternalStore } from 'react';

/*
 * How see-through the glass is (bars, menus, sheets). Kept in this browser, like the theme. The page gets
 * data-glass on <html>; the look itself is CSS variables in globals.css.
 *   clear   the standard Liquid Glass
 *   tinted  more solid, easier to read over busy pictures
 *   solid   no see-through and no blur at all: the lightest on an older phone
 */
export type GlassChoice = 'clear' | 'tinted' | 'solid';

const KEY = 'lune_glass';
const CHOICES: GlassChoice[] = ['clear', 'tinted', 'solid'];

/** Phones with little memory are the ones that stutter while blurring, so they start without it. */
const startingChoice = (): GlassChoice => {
  const memory = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return memory !== undefined && memory <= 2 ? 'solid' : 'clear';
};

const read = (): GlassChoice => {
  try {
    const saved = localStorage.getItem(KEY);
    return CHOICES.includes(saved as GlassChoice) ? (saved as GlassChoice) : startingChoice();
  } catch { return startingChoice(); }
};

let choice: GlassChoice = 'clear';
const listeners = new Set<() => void>();
const apply = (next: GlassChoice) => {
  choice = next;
  document.documentElement.dataset.glass = next;
  listeners.forEach(listener => listener());
};

export const setGlassChoice = (next: GlassChoice) => {
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable: lasts until the page closes */ }
  apply(next);
};

if (typeof window !== 'undefined') {
  apply(read());
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) apply(read()); });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useGlassChoice = () => useSyncExternalStore(subscribe, () => choice, () => 'clear' as GlassChoice);
