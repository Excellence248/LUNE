import { sized } from '@/lib/images';
import { cn } from '@/lib/utils';

const SpaceAvatar = ({ name, src, className = 'h-10 w-10' }: { name: string; src?: string; className?: string }) => (
  src
    ? <img src={sized(src, 256)} alt="" className={cn('rounded-full object-cover', className)} />
    : <span aria-hidden className={cn('flex items-center justify-center rounded-full bg-gradient-to-br from-lune-400/45 to-lune-700/45 font-semibold uppercase text-lune-100', className)}>{name.slice(0, 1) || '?'}</span>
);

export default SpaceAvatar;
