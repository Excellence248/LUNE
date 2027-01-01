import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/** Newer parts of Lune that need the site's owner to switch something on first. Until then their buttons stay hidden. */
export interface Features { news: boolean; translate: boolean }
const NONE: Features = { news: false, translate: false };
let known: Features | null = null;
let asking: Promise<Features> | null = null;

const ask = () => (asking ??= api<Features>('/api/features').then(result => (known = result), () => { asking = null; return NONE; }));

export const useFeatures = (): Features => {
  const [features, setFeatures] = useState(known ?? NONE);
  useEffect(() => { let on = true; void ask().then(result => { if (on) setFeatures(result); }); return () => { on = false; }; }, []);
  return features;
};
