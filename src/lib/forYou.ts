import { useCallback, useEffect, useRef, useState } from 'react';
import type { Post } from '@/context/SocialContext';
import { api } from '@/lib/api';

/*
 * The For you feed: an order made by the server from what the member likes (server/utils/ranking.ts). The order stays put
 * while they scroll; pulling down, or coming back after a while, makes a new one.
 */
interface Answer { available: boolean; items: Post[]; ids: string[] }
interface Feed { owner: string; at: number; items: Post[]; ids: string[] }
const PAGE = 30, STALE_MS = 10 * 60_000;
let kept: Feed | null = null; // survives opening a post and coming back
let missing = false;          // the site hasn't set this up: don't ask again on this visit

export const useForYou = (userId: string | undefined, active: boolean) => {
  const [feed, setFeed] = useState<Feed | null>(() => (kept?.owner === userId ? kept : null));
  const [available, setAvailable] = useState(!missing);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const turn = useRef(0);
  const busy = useRef(false);

  const show = (next: Feed | null) => { kept = next; setFeed(next); };
  const refresh = useCallback(async () => {
    if (!userId || missing) return;
    const mine = ++turn.current;
    try {
      const data = await api<Answer>('/api/posts/for-you');
      if (mine !== turn.current) return;
      if (!data.available) { missing = true; setAvailable(false); return; }
      setFailed(false);
      show({ owner: userId, at: Date.now(), items: data.items, ids: data.ids });
    } catch { if (mine === turn.current) setFailed(true); }
  }, [userId]);

  useEffect(() => {
    if (!active || !userId) return;
    if (kept?.owner === userId && Date.now() - kept.at < STALE_MS) { setFeed(kept); return; }
    setFeed(null);
    void refresh();
  }, [active, userId, refresh]);

  const more = async () => {
    const now = kept;
    if (busy.current || !now?.ids.length) return;
    busy.current = true;
    setLoadingMore(true);
    const mine = turn.current;
    try {
      const next = now.ids.slice(0, PAGE);
      const data = await api<Answer>(`/api/posts/for-you?ids=${next.join(',')}`);
      if (mine === turn.current) show({ ...now, items: [...now.items, ...data.items], ids: now.ids.slice(PAGE) });
    } catch { /* the button and the next scroll try again */ } finally { busy.current = false; setLoadingMore(false); }
  };
  const drop = (id: string) => { if (kept) show({ ...kept, items: kept.items.filter(post => post.id !== id) }); };

  return { available, failed, loading: !feed && !failed, items: feed?.items ?? [], at: feed?.at ?? 0, hasMore: !!feed?.ids.length, loadingMore, refresh, more, drop };
};
