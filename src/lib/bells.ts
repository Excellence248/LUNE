import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface Bell { posts: boolean; stories: boolean; live: boolean }
interface Row extends Bell { target_id: string }

// The bells you have rung, loaded once per visit and kept up to date as you change them.
let cache: Promise<{ available: boolean; byTarget: Map<string, Bell> }> | null = null;
const load = () => (cache ??= api<{ available: boolean; items: Row[] }>('/api/me/bells')
  .then(data => ({ available: data.available, byTarget: new Map(data.items.map(row => [row.target_id, { posts: row.posts, stories: row.stories, live: row.live }])) }))
  .catch(() => { cache = null; return { available: false, byTarget: new Map<string, Bell>() }; }));

/** Call after signing in or out, so the next profile you open asks again. */
export const resetBells = () => { cache = null; };

/** Your bell for one member (null = not rung), whether the feature is on yet, and a way to change it. */
export const useBell = (targetId: string, enabled: boolean) => {
  const [bell, setBell] = useState<Bell | null>(null);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void load().then(data => { if (active) { setAvailable(data.available); setBell(data.byTarget.get(targetId) ?? null); } });
    return () => { active = false; };
  }, [targetId, enabled]);

  const save = useCallback(async (next: Bell) => {
    const result = await api<Bell>(`/api/me/bells/${targetId}`, { method: 'POST', body: next });
    const data = await load();
    const on = result.posts || result.stories || result.live;
    if (on) data.byTarget.set(targetId, result); else data.byTarget.delete(targetId);
    setBell(on ? result : null);
  }, [targetId]);
  return { bell, available, save };
};
