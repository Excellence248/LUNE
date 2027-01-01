import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { animate, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import { tap } from '@/lib/haptics';

/** How far past the first or last stop the glass can be pulled, in stops. */
const GIVE = 0.18;
/** Movement, in pixels, before a press becomes a drag. */
const SLOP = 7;

/** Where the glass is for a finger at `x`: 0 is the first stop. Past the ends it only gives a little. */
export const stopAt = (x: number, left: number, width: number, count: number) => {
  const raw = ((x - left) / width) * count - 0.5;
  const last = count - 1;
  if (raw < 0) return Math.max(-GIVE, raw * 0.3);
  if (raw > last) return Math.min(last + GIVE, last + (raw - last) * 0.3);
  return raw;
};

interface Options {
  count: number;
  /** The chosen stop, or -1 when none is. */
  index: number;
  onSelect: (index: number) => void;
  /** Where the glass starts when it appears, so a bar rebuilt on each page glides on from where it was. */
  from?: number;
}

/**
 * The moving glass of a tab bar. It glides to the chosen stop and stretches with its speed; press it and it lifts;
 * hold and slide, and it follows your finger until you let go over the one you want. Taps and keys work as usual.
 * Put `track` on the row of equal stops (no padding of its own), `bind` on the bar, and `glass` on the lit part.
 */
export const useGlassSlider = ({ count, index, onSelect, from }: Options): {
  track: RefObject<HTMLDivElement>; held: boolean; over: number; glass: object;
  bind: { onPointerDown: (event: PointerEvent) => void; onClickCapture: (event: MouseEvent) => void };
} => {
  const still = !!useReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [over, setOver] = useState(-1);
  const dragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);

  const place = useMotionValue(from !== undefined && from >= 0 ? from : Math.max(0, index));
  const x = useTransform(place, value => `${value * 100}%`);
  // Stretches along the way it moves and thins a little, like a drop; the spring lets it wobble back.
  const speed = useSpring(useVelocity(place), { stiffness: 420, damping: 30 });
  const lift = useSpring(1, { stiffness: 480, damping: 24 });
  const scaleX = useTransform([speed, lift], ([v, l]: number[]) => (still ? 1 : l + Math.min(0.32, Math.abs(v) * 0.028)));
  const scaleY = useTransform([speed, lift], ([v, l]: number[]) => (still ? 1 : l - Math.min(0.14, Math.abs(v) * 0.012)));

  const glide = (to: number) => animate(place, to, still ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 });
  useEffect(() => {
    if (index < 0 || held) return;
    const run = glide(index);
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, held]);
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = (event: PointerEvent) => {
    dragged.current = false;
    const box = track.current?.getBoundingClientRect();
    if (!box || event.button !== 0 || !event.isPrimary || count < 2) return;
    const startX = event.clientX, startY = event.clientY, id = event.pointerId;
    const first = Math.round(stopAt(startX, box.left, box.width, count));
    const onGlass = first === index;
    let last = first;
    if (onGlass) lift.set(1.1);

    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== id) return;
      if (!dragged.current) {
        const dx = Math.abs(e.clientX - startX), dy = Math.abs(e.clientY - startY);
        if (dy > SLOP && dy > dx) { finish(); return; } // scrolling the page, not sliding the glass
        if (dx < SLOP) return;
        dragged.current = true;
        setHeld(true); setOver(first); lift.set(1.14);
      }
      const at = stopAt(e.clientX, box.left, box.width, count);
      // A light spring rather than the exact spot, so it swims to a finger that came down elsewhere.
      if (still) place.set(at); else animate(place, at, { type: 'spring', stiffness: 900, damping: 50 });
      const near = Math.min(count - 1, Math.max(0, Math.round(at)));
      if (near !== last) { last = near; setOver(near); tap(5); }
    };
    const finish = (chosen?: number) => {
      stop.current?.();
      stop.current = null;
      lift.set(1); setHeld(false); setOver(-1);
      if (chosen === undefined) { if (index >= 0) glide(index); return; }
      glide(chosen);
      if (chosen !== index) onSelect(chosen);
    };
    const up = (e: globalThis.PointerEvent) => { if (e.pointerId === id) finish(dragged.current ? last : undefined); };
    const cancel = (e: globalThis.PointerEvent) => { if (e.pointerId === id) finish(); };
    stop.current?.();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    stop.current = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); };
  };

  return {
    track, held, over,
    glass: { style: { width: `${100 / count}%`, x, scaleX, scaleY }, initial: false, animate: { opacity: index >= 0 || held ? 1 : 0 } },
    bind: {
      onPointerDown,
      // Letting go after a slide also clicks whatever is under the finger: the slide already chose.
      onClickCapture: event => { if (!dragged.current) return; dragged.current = false; event.preventDefault(); event.stopPropagation(); },
    },
  };
};
