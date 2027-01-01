import type { CSSProperties, InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> { value: number; min: number; max: number }

/** A range slider with a filled track and a glass knob that turns clear while you hold it. */
const GlassRange = ({ value, min, max, className, style, ...props }: Props) => (
  <input {...props} type="range" value={value} min={min} max={max} className={cn('glass-range', className)}
    style={{ ...style, '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties} />
);

export default GlassRange;
