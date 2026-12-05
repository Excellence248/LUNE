import { useEffect, useRef, useState } from 'react';
import { Hand } from 'lucide-react';
import { gesture, useGestureSensitivity } from '@/lib/gestures';
import { cn } from '@/lib/utils';

/** A little area to feel the current gesture sensitivity: swipe sideways, pull down, or hold. */
const GestureTryPad = () => {
  useGestureSensitivity(); // re-render when the slider moves
  const [result, setResult] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (hold.current) clearTimeout(hold.current); if (clear.current) clearTimeout(clear.current); }, []);

  const show = (text: string) => {
    setResult(text);
    navigator.vibrate?.(12);
    if (clear.current) clearTimeout(clear.current);
    clear.current = setTimeout(() => setResult(null), 1400);
  };
  const stopHold = () => { if (hold.current) { clearTimeout(hold.current); hold.current = null; } };

  return (
    <div
      role="application"
      aria-label="Try the gesture sensitivity: swipe sideways, pull down or hold"
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, y: event.clientY, t: performance.now() };
        setProgress(0);
        stopHold();
        hold.current = setTimeout(() => { hold.current = null; start.current = null; setProgress(0); show('Hold ✓'); }, gesture(420));
      }}
      onPointerMove={event => {
        const s = start.current;
        if (!s) return;
        const dx = event.clientX - s.x;
        const dy = event.clientY - s.y;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) stopHold();
        setProgress(Math.min(1, Math.max(Math.abs(dx) / gesture(70), Math.max(0, dy) / gesture(72))));
      }}
      onPointerUp={event => {
        stopHold();
        const s = start.current;
        start.current = null;
        setProgress(0);
        if (!s) return;
        const dx = event.clientX - s.x;
        const dy = event.clientY - s.y;
        if (Math.abs(dx) >= gesture(70) && Math.abs(dx) > Math.abs(dy)) show(dx < 0 ? 'Swipe left ✓' : 'Swipe right ✓');
        else if (dy >= gesture(72)) show('Pull ✓');
        else if (Math.abs(dx) > 12 || dy > 12) show('Not far enough');
      }}
      onPointerCancel={() => { stopHold(); start.current = null; setProgress(0); }}
      style={{ touchAction: 'none' }}
      className="relative flex h-24 select-none items-center justify-center overflow-hidden rounded-2xl border border-dashed border-white/15 bg-white/[0.03] text-sm text-white/55"
    >
      <span className="absolute inset-y-0 left-0 bg-lune-500/15 transition-[width] duration-75" style={{ width: `${progress * 100}%` }} aria-hidden />
      <span className={cn('relative flex items-center gap-2', result && 'font-semibold text-lune-200')} aria-live="polite">
        {!result && <Hand size={16} aria-hidden />}
        {result ?? 'Try it here: swipe sideways, pull down, or hold'}
      </span>
    </div>
  );
};

export default GestureTryPad;
