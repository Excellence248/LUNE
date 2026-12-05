import { cn } from '@/lib/utils';

/**
 * Placeholder shapes shown while something loads, so the page keeps its layout instead of jumping when
 * the content arrives. They pulse gently and are hidden from screen readers (the label says "Loading").
 */
const Bar = ({ className }: { className?: string }) => <div className={cn('rounded-full bg-white/[0.07]', className)} />;

const Frame = ({ label = 'Loading', className, children }: { label?: string; className?: string; children: React.ReactNode }) => (
  <div role="status" aria-label={label} className={cn('animate-pulse', className)}>
    <span className="sr-only">{label}…</span>
    <div aria-hidden>{children}</div>
  </div>
);

/** Posts in a feed or list. */
export const PostListSkeleton = ({ count = 3, label = 'Loading posts' }: { count?: number; label?: string }) => (
  <Frame label={label} className="divide-y divide-white/[0.06]">
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className="flex gap-3.5 px-4 py-5 md:px-6">
        <div className="h-11 w-11 shrink-0 rounded-full bg-white/[0.07]" />
        <div className="flex-1 space-y-3 pt-1">
          <Bar className="h-3 w-40" />
          <Bar className="h-3 w-full" />
          <Bar className={cn('h-3', index % 2 ? 'w-1/2' : 'w-3/4')} />
          <div className="flex gap-8 pt-1"><Bar className="h-3 w-8" /><Bar className="h-3 w-8" /><Bar className="h-3 w-8" /></div>
        </div>
      </div>
    ))}
  </Frame>
);

/** Rows of people, communities, notifications or friends: a round picture and two lines. */
export const RowListSkeleton = ({ count = 5, label = 'Loading', square = false }: { count?: number; label?: string; square?: boolean }) => (
  <Frame label={label} className="divide-y divide-white/[0.06] overflow-hidden rounded-3xl border border-white/10 glass-soft">
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className="flex items-center gap-3 px-4 py-3.5">
        <div className={cn('h-10 w-10 shrink-0 bg-white/[0.07]', square ? 'rounded-xl' : 'rounded-full')} />
        <div className="flex-1 space-y-2">
          <Bar className={cn('h-3', index % 3 === 0 ? 'w-1/3' : index % 3 === 1 ? 'w-1/2' : 'w-2/5')} />
          <Bar className="h-2.5 w-1/4" />
        </div>
        <Bar className="h-3 w-10" />
      </div>
    ))}
  </Frame>
);

/** Community cards in a grid. */
export const CardGridSkeleton = ({ count = 6, label = 'Loading communities' }: { count?: number; label?: string }) => (
  <Frame label={label} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className="overflow-hidden rounded-2xl border border-white/10 glass-soft">
        <div className="h-20 bg-white/[0.05]" />
        <div className="-mt-6 space-y-2.5 px-4 pb-4">
          <div className="h-12 w-12 rounded-2xl bg-white/[0.09] ring-2 ring-background" />
          <Bar className="h-3.5 w-2/3" />
          <Bar className="h-2.5 w-1/3" />
          <Bar className="h-2.5 w-full" />
        </div>
      </div>
    ))}
  </Frame>
);

/** A profile or community header: cover, picture, name and a few lines. */
export const HeaderSkeleton = ({ label = 'Loading profile' }: { label?: string }) => (
  <Frame label={label} className="overflow-hidden rounded-3xl border border-white/10 glass-soft">
    <div className="h-32 bg-white/[0.05] sm:h-40" />
    <div className="space-y-3 px-5 pb-6">
      <div className="-mt-9 h-[72px] w-[72px] rounded-full bg-white/[0.09] ring-4 ring-background" />
      <Bar className="h-5 w-48" />
      <Bar className="h-3 w-32" />
      <Bar className="h-3 w-3/4" />
      <div className="flex gap-6 pt-1"><Bar className="h-3 w-16" /><Bar className="h-3 w-16" /><Bar className="h-3 w-16" /></div>
    </div>
  </Frame>
);

/** A big summary card (rewards, invite) above a list. */
export const SummarySkeleton = ({ label = 'Loading' }: { label?: string }) => (
  <Frame label={label} className="space-y-4">
    <div className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-6">
      <div className="flex justify-between"><Bar className="h-6 w-32" /><Bar className="h-6 w-20" /></div>
      <Bar className="h-2.5 w-full" />
      <div className="flex gap-2"><Bar className="h-8 w-36" /><Bar className="h-8 w-36" /></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-[72px] rounded-2xl bg-white/[0.04]" />)}
    </div>
  </Frame>
);
