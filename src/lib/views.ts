import { api } from '@/lib/api';

/*
 * View counts. A post counts as viewed once at least half of it has been on screen for a second. Each post
 * is sent once per visit, in batches every few seconds, so scrolling costs one small request now and then.
 */
const counted = new Set<string>();
const queue: string[] = [];
let timer = 0;
const pending = new Map<Element, number>();

const flush = () => {
  timer = 0;
  const ids = queue.splice(0, 50);
  if (ids.length) void api('/api/posts/views', { method: 'POST', body: { ids } }).catch(() => undefined);
  if (queue.length) timer = window.setTimeout(flush, 3000);
};

const count = (id: string) => {
  if (counted.has(id)) return;
  counted.add(id);
  queue.push(id);
  if (!timer) timer = window.setTimeout(flush, 3000);
};

const ids = new WeakMap<Element, string>();
let observer: IntersectionObserver | null = null;
const shared = () => observer ??= new IntersectionObserver(entries => {
  for (const entry of entries) {
    const id = ids.get(entry.target);
    if (!id) continue;
    if (entry.isIntersecting) {
      if (!pending.has(entry.target)) pending.set(entry.target, window.setTimeout(() => { pending.delete(entry.target); count(id); }, 1000));
    } else {
      window.clearTimeout(pending.get(entry.target));
      pending.delete(entry.target);
    }
  }
}, { threshold: 0.5 });

/** Counts a view of post `id` when `element` has been half on screen for a second. Returns the cleanup. */
export const watchView = (element: Element, id: string) => {
  if (typeof IntersectionObserver === 'undefined' || counted.has(id)) return () => undefined;
  ids.set(element, id);
  shared().observe(element);
  return () => {
    observer?.unobserve(element);
    window.clearTimeout(pending.get(element));
    pending.delete(element);
  };
};

/** 1234 → "1.2K", like X. */
export const compactCount = (value: number) =>
  new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
