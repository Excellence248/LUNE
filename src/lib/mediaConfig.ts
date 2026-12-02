/** What uploads the server allows right now (see /api/media/config). */
export interface MediaConfig { direct: boolean; maxVideoBytes: number; prefix: string | null }

const FALLBACK: MediaConfig = { direct: false, maxVideoBytes: 4 * 1024 * 1024, prefix: null };
let cached: Promise<MediaConfig> | null = null;

/** Asked once per visit. If it can't be reached, videos stay limited to 4 MB. */
export const getMediaConfig = (): Promise<MediaConfig> => {
  if (!cached) {
    cached = fetch('/api/media/config', { credentials: 'same-origin' })
      .then(res => (res.ok ? (res.json() as Promise<MediaConfig>) : FALLBACK))
      .catch(() => FALLBACK);
    // A signed-out answer or a failure must not stick for the whole visit.
    void cached.then(config => { if (!config.direct) setTimeout(() => { cached = null; }, 60_000); });
  }
  return cached;
};

/** Call after signing in or out, so the answer is asked again. */
export const resetMediaConfig = () => { cached = null; };
