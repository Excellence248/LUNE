import { motion } from 'framer-motion';
import { useGlassSlider } from '@/hooks/useGlassSlider';
import { cn } from '@/lib/utils';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  className?: string;
}

/** A glass capsule of tabs. Tap one, slide the lit part to it, or use the arrow keys. */
const Segmented = <T extends string>({ label, value, options, onChange, className }: SegmentedProps<T>) => {
  const index = options.findIndex(([option]) => option === value);
  const slider = useGlassSlider({ count: options.length, index, onSelect: next => onChange(options[next][0]) });
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next][0]);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div {...slider.bind} data-no-swipe className={cn('glass h-11 touch-pan-y select-none rounded-full p-1', className)}>
      <div ref={slider.track} role="tablist" aria-label={label} onKeyDown={move} className="relative flex h-full items-stretch">
        <motion.span {...slider.glass} aria-hidden data-held={slider.held || undefined} className="glass-thumb pointer-events-none absolute inset-y-0 left-0 rounded-full" />
        {options.map(([option, text], at) => {
          const active = option === value;
          const lit = slider.held ? slider.over === at : active;
          return (
            <button key={option} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} onClick={() => onChange(option)}
              className={cn('relative min-w-0 flex-1 basis-0 truncate rounded-full px-2 text-sm font-semibold transition-colors', lit ? 'text-white' : 'text-white/60 hover:text-white')}>
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default Segmented;
