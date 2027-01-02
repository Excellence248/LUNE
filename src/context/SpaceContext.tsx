import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useWallet } from '@/context/WalletContext';
import { useSpaceRoom } from '@/lib/spaces/useSpaceRoom';

/**
 * The audio space you are in, kept at the app level (like calls), so it keeps playing while you move
 * around Lune. The Space page shows it in full; everywhere else a mini-player shows it small.
 */

export interface ActiveSpace { id: string; host: boolean; title?: string; topic?: string | null; chat?: boolean; requests?: boolean; record?: boolean }
export type SpaceRoom = ReturnType<typeof useSpaceRoom>;

interface SpaceControl {
  active: ActiveSpace | null;
  room: SpaceRoom | null;
  /** Join (or start, as host) a space. Joining another one leaves the current one first. */
  join: (space: ActiveSpace) => void;
  /** Leave the space (or end it, for the host) and stop the audio. */
  leave: (endForEveryone?: boolean) => void;
  /** Forget a space that has ended or failed. */
  dismiss: () => void;
}

const SpaceContext = createContext<SpaceControl | null>(null);

/** Runs the connection for one space and reports its state upward. Remounted for each new space. */
const ActiveRoom = ({ space, onChange }: { space: ActiveSpace; onChange: (room: SpaceRoom) => void }) => {
  const { user } = useWallet();
  const me = useMemo(() => (user ? { id: user.id, name: user.username, avatar: user.avatar } : null), [user?.id, user?.username, user?.avatar]);
  const room = useSpaceRoom(space.id, me, { host: space.host, title: space.title, topic: space.topic, chat: space.chat, requests: space.requests, record: space.record }, !!me);
  // The state values only change when the room does, and the actions are stable, so this does not loop.
  useEffect(() => { onChange(room); }, [room.members, room.status, room.error, room.role, room.muted, room.hand, room.speaking, room.roomTitle, room.audioBlocked,
    room.info, room.offline, room.invited, room.chat, room.reactions, room.endedAt, room.replay, room.agreed]);
  return null;
};

export const SpaceProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useWallet();
  const [active, setActive] = useState<ActiveSpace | null>(null);
  const [room, setRoom] = useState<SpaceRoom | null>(null);

  // Signing out leaves the space.
  useEffect(() => { if (!user) { setActive(null); setRoom(null); } }, [user?.id]);

  const join = useCallback((space: ActiveSpace) => {
    setActive(current => {
      if (current && current.id === space.id) return current;
      return space;
    });
    setRoom(previous => (previous && active?.id === space.id ? previous : null));
  }, [active?.id]);

  const leave = useCallback((endForEveryone = false) => {
    if (room) { if (endForEveryone) room.end(); else room.leave(); }
    setActive(null);
    setRoom(null);
  }, [room]);

  const dismiss = useCallback(() => { setActive(null); setRoom(null); }, []);

  const value = useMemo(() => ({ active, room, join, leave, dismiss }), [active, room, join, leave, dismiss]);
  return (
    <SpaceContext.Provider value={value}>
      {active && <ActiveRoom key={`${active.id}:${active.host}`} space={active} onChange={setRoom} />}
      {children}
    </SpaceContext.Provider>
  );
};

export const useSpace = () => {
  const context = useContext(SpaceContext);
  if (!context) throw new Error('useSpace must be used within a SpaceProvider');
  return context;
};
