import { useSyncExternalStore } from 'react';

/*
 * Light / dark mode. The choice is kept in this browser (localStorage): "dark" (the default), "light", or
 * "system" to follow the device. The page gets class "light" on <html> when light is showing; the colours
 * themselves are CSS variables (see globals.css). index.html runs the same logic before the page paints so
 * there is no flash.
 */
export type ThemeChoice = 'dark' | 'light' | 'system';
export type ShownTheme = 'dark' | 'light';

const KEY = 'lune_theme';
const CHOICES: ThemeChoice[] = ['dark', 'light', 'system'];
const BAR = { dark: '#07050c', light: '#f5f2fc' } as const;

const read = (): ThemeChoice => {
  try {
    const saved = localStorage.getItem(KEY);
    return CHOICES.includes(saved as ThemeChoice) ? (saved as ThemeChoice) : 'dark';
  } catch { return 'dark'; }
};

const systemLight = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches;
const resolve = (choice: ThemeChoice): ShownTheme => (choice === 'system' ? (systemLight() ? 'light' : 'dark') : choice);

let choice: ThemeChoice = read();
let shown: ShownTheme = resolve(choice);
const listeners = new Set<() => void>();

const apply = () => {
  shown = resolve(choice);
  const root = document.documentElement;
  root.classList.toggle('light', shown === 'light');
  root.style.colorScheme = shown;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[shown]);
  listeners.forEach(listener => listener());
};

export const setThemeChoice = (next: ThemeChoice) => {
  choice = next;
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable: the choice lasts until the page closes */ }
  apply();
};

if (typeof window !== 'undefined') {
  apply();
  // Follow the device while "system" is chosen, and other tabs.
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (choice === 'system') apply(); });
  window.addEventListener('storage', event => { if (event.key === KEY) { choice = read(); apply(); } });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** The member's choice, and the theme actually showing right now. */
export const useThemeChoice = () => ({
  choice: useSyncExternalStore(subscribe, () => choice, () => 'dark' as ThemeChoice),
  shown: useSyncExternalStore(subscribe, () => shown, () => 'dark' as ShownTheme),
});
