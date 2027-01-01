import { useId } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  className?: string;
}

/** A glass capsule of tabs; the lit part slides to the one you choose. Arrow keys move between them. */
const Segmented = <T extends string>({ label, value, options, onChange, className }: SegmentedProps<T>) => {
  const id = useId();
  const still = useReducedMotion();
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (options.findIndex(([option]) => option === value) + step + options.length) % options.length;
    onChange(options[next][0]);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={move} className={cn('glass flex h-11 items-stretch rounded-full p-1', className)}>
      {options.map(([option, text]) => {
        const active = option === value;
        return (
          <button key={option} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} onClick={() => onChange(option)}
            className={cn('relative flex-1 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors', active ? 'text-white' : 'text-white/60 hover:text-white')}>
            {active && <motion.span layoutId={`${id}-thumb`} layoutDependency={value} aria-hidden className="glass-thumb absolute inset-0 rounded-full" transition={still ? { duration: 0 } : { type: 'spring', bounce: 0.2, duration: 0.45 }} />}
            <span className="relative">{text}</span>
          </button>
        );
      })}
    </div>
  );
};

export default Segmented;
