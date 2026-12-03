import { useSyncExternalStore } from 'react';

/*
 * Gesture sensitivity: how far a pull or swipe must travel, and how long a press must be held, before
 * Lune acts on it. (The screen's own touch sensitivity is a phone setting no app can change.) Kept in
 * this browser (localStorage), like the theme. High reacts to shorter, quicker gestures; Low needs
 * longer, slower ones, for people who set them off by accident.
 */
export type GestureSensitivity = 'low' | 'normal' | 'high';

const KEY = 'lune:gesture-sensitivity';
const SCALE: Record<GestureSensitivity, number> = { low: 1.5, normal: 1, high: 0.65 };
const listeners = new Set<() => void>();

export const getGestureSensitivity = (): GestureSensitivity => {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'low' || saved === 'high' ? saved : 'normal';
  } catch {
    return 'normal';
  }
};

export const setGestureSensitivity = (value: GestureSensitivity) => {
  try { localStorage.setItem(KEY, value); } catch { /* storage unavailable: lasts until the page closes */ }
  listeners.forEach(listener => listener());
};

export const useGestureSensitivity = () =>
  useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, getGestureSensitivity, () => 'normal' as const);

/** A gesture's distance (px) or hold time (ms), scaled for the chosen sensitivity. */
export const gesture = (base: number) => Math.round(base * SCALE[getGestureSensitivity()]);
