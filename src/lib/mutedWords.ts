import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import { mutedMatcher } from '@/lib/mutedMatcher';

/*
 * Words a member muted: posts that contain one are hidden from their feeds and search. The list lives on the
 * server (so it follows them between devices) and is kept here so every screen filters the same way.
 */
let words: string[] = [];
let loadedFor: string | null = null;
const listeners = new Set<() => void>();
const publish = (next: string[]) => { words = next; listeners.forEach(listener => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const addMutedWord = async (word: string) => {
  const clean = word.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  const result = await api<{ word: string }>('/api/me/muted-words', { method: 'POST', body: { action: 'add', word: clean } });
  publish([result.word, ...words.filter(existing => existing !== result.word)]);
};

export const removeMutedWord = async (word: string) => {
  await api('/api/me/muted-words', { method: 'POST', body: { action: 'remove', word } });
  publish(words.filter(existing => existing !== word));
};

/** The muted words (loaded once per signed-in member) and a filter for any list of posts. */
export const useMutedWords = (userId: string | undefined) => {
  const list = useSyncExternalStore(subscribe, () => words);
  useEffect(() => {
    if (!userId) { loadedFor = null; if (words.length) publish([]); return; }
    if (loadedFor === userId) return;
    loadedFor = userId;
    api<string[]>('/api/me/muted-words').then(publish).catch(() => { loadedFor = null; });
  }, [userId]);
  const matcher = useMemo(() => mutedMatcher(list), [list]);
  const hides = useMemo(() => (post: { user_id: string; content?: string | null }) =>
    !!matcher && post.user_id !== userId && !!post.content && matcher.test(post.content), [matcher, userId]);
  return { words: list, hides };
};
