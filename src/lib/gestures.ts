import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';

/*
 * Gesture sensitivity: how far a pull or swipe must travel, and how long a press must be held, before
 * Lune acts on it. (The screen's own touch sensitivity is a phone setting no app can change.) Kept in
 * this browser (localStorage), like the theme. Five steps: 5 reacts to the shortest, quickest gestures;
 * 1 needs longer, slower ones, for people who set them off by accident.
 */
export type GestureSensitivity = 1 | 2 | 3 | 4 | 5;

export const SENSITIVITY_STEPS: { value: GestureSensitivity; label: string }[] = [
  { value: 1, label: 'Very low' },
  { value: 2, label: 'Low' },
  { value: 3, label: 'Normal' },
  { value: 4, label: 'High' },
  { value: 5, label: 'Very high' },
];

const KEY = 'lune:gesture-sensitivity';
const SCALE: Record<GestureSensitivity, number> = { 1: 1.6, 2: 1.3, 3: 1, 4: 0.8, 5: 0.62 };
// The earlier three choices, so nobody's setting changes under them.
const LEGACY: Record<string, GestureSensitivity> = { low: 1, normal: 3, high: 5 };
const listeners = new Set<() => void>();

export const getGestureSensitivity = (): GestureSensitivity => {
  try {
    const saved = localStorage.getItem(KEY) ?? '';
    const step = Number(saved);
    if (step >= 1 && step <= 5 && Number.isInteger(step)) return step as GestureSensitivity;
    return LEGACY[saved] ?? 3;
  } catch {
    return 3;
  }
};

export const setGestureSensitivity = (value: GestureSensitivity) => {
  try { localStorage.setItem(KEY, String(value)); } catch { /* storage unavailable: lasts until the page closes */ }
  listeners.forEach(listener => listener());
};

export const useGestureSensitivity = () =>
  useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, getGestureSensitivity, () => 3 as const);

/** A gesture's distance (px) or hold time (ms), scaled for the chosen sensitivity. */
export const gesture = (base: number) => Math.round(base * SCALE[getGestureSensitivity()]);

/** Elements that handle their own sideways swipes (or text), where a tab swipe must not start. */
const OWN_SWIPES = 'input, textarea, select, [contenteditable="true"], [data-no-tab-swipe], .tg-row, .lune-carousel, [data-no-swipe]';

/**
 * Swipe left or right across `ref` to move to the next or previous tab, like the X and WhatsApp apps.
 * Only clearly sideways swipes count (vertical scrolling is left alone), the distance follows the
 * gesture sensitivity, and swipes that start on a picture carousel, a chat message or a text box are
 * ignored. Touch only: with a mouse, use the tabs.
 */
export const useSwipeTabs = (ref: RefObject<HTMLElement | null>, onNext: () => void, onPrevious: () => void, enabled = true) => {
  const handlers = useRef({ onNext, onPrevious });
  handlers.current = { onNext, onPrevious };
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    // Touch events, not pointer events: the browser cancels a pointer once it starts scrolling, but
    // always reports where the finger lifted.
    let start: { x: number; y: number; t: number } | null = null;
    const down = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (event.touches.length > 1 || !touch || (event.target as HTMLElement | null)?.closest(OWN_SWIPES)) { start = null; return; }
      start = { x: touch.clientX, y: touch.clientY, t: performance.now() };
    };
    const up = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const quick = performance.now() - start.t < 700;
      start = null;
      if (!quick || Math.abs(dx) < gesture(70) || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      navigator.vibrate?.(8);
      if (dx < 0) handlers.current.onNext(); else handlers.current.onPrevious();
    };
    const cancel = () => { start = null; };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchend', up, { passive: true });
    el.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', cancel);
    };
  }, [ref, enabled]);
};
