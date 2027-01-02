/** What the page shows about a space before you join it. */
export type SpacePreview =
  | { state: 'live'; title: string; topic: string | null; hostId: string; hostName: string; hostAvatar: string; startedAt: number; people: number }
  | { state: 'planned'; title: string; topic: string | null; hostId: string; hostName: string; hostAvatar: string; startsAt: string }
  | { state: 'over' };

export interface PlannedSpace { id: string; title: string; topic: string | null; startsAt: string; hostId: string; hostName: string; hostAvatar: string; waiting: number; reminded: boolean }

/** A recorded space. */
export interface SpaceReplay { id: string; title: string; topic: string | null; started_at: string; duration_ms: number; plays: number; host_id: string; host_name: string; host_avatar: string }

// The server keeps the same two lists and refuses anything else (server/utils/spaces.ts).
export const SPACE_TOPICS = ['Crypto', 'Music', 'Tech', 'Art', 'Gaming', 'Business', 'Sports', 'Life'];
export const SPACE_REACTIONS = ['❤️', '👏', '😂', '🔥', '💯', '🎉'];

/** 4:07, 1:04:07. */
export const elapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const DAY = 86_400_000;
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** "Today, 20:00", "Tomorrow, 20:00", "Fri 9 Jan, 20:00", or "Starting soon" once the time has come. */
export const startsLabel = (iso: string, now = new Date()) => {
  const at = new Date(iso);
  if (at.getTime() <= now.getTime()) return 'Starting soon';
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((midnight(at) - midnight(now)) / DAY);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Tomorrow, ${time}`;
  return `${at.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
};

export const spaceLink = (id: string) => `${window.location.origin}/spaces/${id}`;

/** The id in a link to one of this site's own spaces, or null. */
export const spaceIdIn = (url: string): string | null => {
  try {
    const { origin, pathname } = new URL(url);
    return origin === window.location.origin ? /^\/spaces\/([A-Za-z0-9_-]{1,64})\/?$/.exec(pathname)?.[1] ?? null : null;
  } catch { return null; }
};
