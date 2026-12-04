import { api } from '@/lib/api';

// Whether the signed-in member has switched on their subscription plan, asked once per member per visit.
let cache: { userId: string; active: Promise<boolean> } | null = null;

export const myPlanActive = (userId: string): Promise<boolean> => {
  if (!cache || cache.userId !== userId) {
    cache = { userId, active: api<{ available: boolean; plan?: { active: boolean } | null }>('/api/me/creator').then(data => !!data.available && !!data.plan?.active).catch(() => false) };
  }
  return cache.active;
};

/** Forget the answer, for after switching the plan on or off. */
export const forgetMyPlan = () => { cache = null; };
