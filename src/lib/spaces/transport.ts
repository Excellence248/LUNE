import { ApiError, api } from '@/lib/api';

/*
 * Space signalling over plain HTTP. About once a second the browser reports its presence and
 * receives who is in the room plus any connection messages addressed to it. The server stamps the
 * sender and decides who the host is, so neither can be faked.
 */

export interface SpaceMessage {
  from: string;
  to: string | null;
  event: 'signal' | 'control' | 'chat' | 'reaction';
  payload: Record<string, unknown>;
}

interface PollResult<M, R> {
  members: M[];
  room: R | null;
  /** Whether chat, reactions and removing people are switched on (a database update the site may not have yet). */
  extras: boolean;
  signals: { id: number; from_id: string; to_id: string | null; event: SpaceMessage['event']; payload: Record<string, unknown> }[];
  last: number;
}

interface TransportOptions<M, R> {
  /** Extra listing details while hosting, read on every poll so the listener count stays fresh. */
  lobby?: () => object;
  onRoom: (room: R | null, extras: boolean) => void;
  /** The connection dropped (true) or came back (false) after we were in. */
  onOffline: (offline: boolean) => void;
  onMembers: (members: M[]) => void;
  onMessage: (message: SpaceMessage) => void;
  onReady: () => void;
  onError: (message: string) => void;
}

const POLL_MS = 1000;
const PAGE = 200;
const OFFLINE_AFTER = 3;

export const createSpaceTransport = <M, R>(spaceId: string, { lobby, onRoom, onOffline, onMembers, onMessage, onReady, onError }: TransportOptions<M, R>) => {
  const base = `/api/spaces/${encodeURIComponent(spaceId)}`;
  let meta: object | null = null;
  const body = () => ({ meta: { ...meta, away: document.visibilityState === 'hidden' }, lobby: lobby?.(), after });
  let after = 0;
  let ready = false;
  let closed = false;
  let failures = 0;
  let inFlight = false;
  let rerun = false;
  let current: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastMembers = '';
  let lastRoom = '';

  const poll = () => {
    if (closed || !meta) return;
    if (inFlight) { rerun = true; return; }
    current = report();
  };
  const report = async () => {
    inFlight = true;
    clearTimeout(timer);
    try {
      const data = await api<PollResult<M, R>>(`${base}/poll`, { method: 'POST', body: body() });
      if (closed) return;
      if (failures >= OFFLINE_AFTER) onOffline(false);
      failures = 0;
      // A full page means more are waiting; continue from the last one received.
      after = ready && data.signals.length === PAGE ? data.signals[PAGE - 1].id : data.last;
      const room = JSON.stringify([data.room, data.extras]);
      if (room !== lastRoom) { lastRoom = room; onRoom(data.room, data.extras); }
      const members = JSON.stringify(data.members);
      if (members !== lastMembers) { lastMembers = members; onMembers(data.members); }
      // Of what was sent before we joined, only the last couple of minutes of chat is for us.
      for (const s of data.signals) if (ready || s.event === 'chat') onMessage({ from: s.from_id, to: s.to_id, event: s.event, payload: s.payload });
      if (!ready) { ready = true; onReady(); }
    } catch (error) {
      if (error instanceof ApiError && ([401, 403, 409].includes(error.status))) { closed = true; onError(error.message); return; }
      failures += 1;
      if (ready && failures === OFFLINE_AFTER) onOffline(true);
      // A short drop is ridden out; only a long one, or never getting in, gives up.
      if (failures === (ready ? 60 : 5)) { closed = true; onError('Could not connect to the audio service. Check your connection.'); }
    } finally {
      inFlight = false;
      if (!closed) timer = setTimeout(poll, rerun ? 0 : POLL_MS);
      rerun = false;
    }
  };

  // The phone may pause us the moment we leave the screen, so say so at once: the server then holds our place.
  let leaving = false; // browsers report "hidden" once more right after pagehide
  const onHide = () => {
    if (closed || leaving || !meta || !ready || document.visibilityState !== 'hidden') return;
    void fetch(`${base}/poll`, { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) }).catch(() => undefined);
  };
  // Really closing (not just leaving the screen): our place is not held.
  const onClose = (event: PageTransitionEvent) => {
    if (closed || !meta || !ready || event.persisted) return;
    leaving = true;
    navigator.sendBeacon?.(`${base}/poll`, new Blob([JSON.stringify({ ...body(), meta: { ...meta, away: false } })], { type: 'application/json' }));
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onClose);
  const unlisten = () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onClose); };

  return {
    /** Checks in right away, e.g. after the app was in the background. */
    wake: () => { poll(); },
    /** Sets this member's presence details and sends them right away. */
    track: (next: object) => { meta = next; poll(); },
    send: (event: SpaceMessage['event'], payload: object, to?: string) => api<{ ok: boolean }>(`${base}/send`, { method: 'POST', body: { event, payload, to } }),
    close: () => {
      if (closed) return;
      closed = true;
      unlisten();
      clearTimeout(timer);
      // After any report still on its way, which would otherwise put us (or the whole space) back.
      void current.then(() => api(`${base}/leave`, { method: 'POST', body: {} })).catch(() => undefined);
    },
  };
};

export type SpaceTransport = ReturnType<typeof createSpaceTransport>;
