import { useMemo, useSyncExternalStore } from 'react';

/*
 * Saved drafts: posts you started and set aside ("Save draft" under the post box). They live on this device only
 * (text only, up to 30), so they never reach the server until you post one.
 */
export interface Draft { id: string; text: string; at: number }

const MAX = 30;
const listeners = new Set<() => void>();
const memory = new Map<string, Draft[]>();
let version = 0;

const keyOf = (userId: string) => `lune:drafts:${userId}`;

const read = (userId: string): Draft[] => {
  try {
    const raw = localStorage.getItem(keyOf(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((row): row is Draft => !!row && typeof row.id === 'string' && typeof row.text === 'string' && typeof row.at === 'number') : [];
  } catch { return memory.get(userId) ?? []; }
};

const write = (userId: string, list: Draft[]) => {
  memory.set(userId, list);
  try { if (list.length) localStorage.setItem(keyOf(userId), JSON.stringify(list)); else localStorage.removeItem(keyOf(userId)); } catch { /* kept in memory */ }
  version += 1;
  listeners.forEach(listener => listener());
};

/** Sets a draft aside (newest first). Returns false when there is nothing to save. */
export const saveDraft = (userId: string, text: string) => {
  const clean = text.trim();
  if (!clean) return false;
  const existing = read(userId).filter(draft => draft.text !== clean);
  write(userId, [{ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: clean.slice(0, 2000), at: Date.now() }, ...existing].slice(0, MAX));
  return true;
};

export const removeDraft = (userId: string, id: string) => write(userId, read(userId).filter(draft => draft.id !== id));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key?.startsWith('lune:drafts:')) { version += 1; listener(); } };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
};

/** The member's saved drafts, newest first; updates when one is saved or removed (also from another tab). */
export const useDrafts = (userId: string | undefined) => {
  const v = useSyncExternalStore(subscribe, () => version, () => 0);
  return useMemo(() => (userId ? read(userId) : []), [userId, v]); // eslint-disable-line react-hooks/exhaustive-deps
};
