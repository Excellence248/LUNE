import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';

export interface Preview { url: string; title: string; description: string | null; image: string | null; site: string }

/** Web addresses in post text (the trailing full stop, comma or bracket is not part of the link). */
export const URL_PATTERN = /https?:\/\/[^\s<>"]+[^\s<>"'.,:;!?)\]]/;
export const firstLink = (text: string) => URL_PATTERN.exec(text)?.[0] ?? null;

/** example.com/path… shown in place of a long address. */
export const shortLink = (url: string) => {
  try {
    const parsed = new URL(url);
    const shown = parsed.hostname.replace(/^www\./, '') + (parsed.pathname === '/' ? '' : parsed.pathname) + parsed.search;
    return shown.length > 40 ? `${shown.slice(0, 39)}…` : shown;
  } catch { return url; }
};

// One request per link per visit, shared by every card that shows it.
const cache = new Map<string, Promise<Preview | null>>();
const load = (url: string) => {
  let pending = cache.get(url);
  if (!pending) {
    pending = fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, { credentials: 'same-origin' })
      .then(response => (response.ok ? response.json() : null))
      .then((data: { preview?: Preview | null } | null) => data?.preview ?? null)
      .catch(() => null);
    cache.set(url, pending);
  }
  return pending;
};

/** A card with the page's title, description and picture, for the first link in a post. */
const LinkPreview = ({ url }: { url: string }) => {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [brokenImage, setBrokenImage] = useState(false);
  useEffect(() => {
    let active = true;
    setPreview(null);
    setBrokenImage(false);
    void load(url).then(result => { if (active) setPreview(result); });
    return () => { active = false; };
  }, [url]);
  if (!preview) return null;
  const image = preview.image && !brokenImage ? preview.image : null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={event => event.stopPropagation()}
      className="mt-3 block overflow-hidden rounded-2xl border border-white/10 transition-colors hover:border-lune-400/40 hover:bg-white/[0.02]">
      {image && (
        <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBrokenImage(true)}
          className="aspect-[1.91/1] w-full border-b border-white/10 bg-black/30 object-cover" />
      )}
      <div className="space-y-0.5 px-3.5 py-2.5">
        <p className="flex items-center gap-1 text-xs text-white/40"><ExternalLink size={11} />{preview.site}</p>
        <p className="line-clamp-2 text-sm font-semibold text-white/90">{preview.title}</p>
        {preview.description && <p className="line-clamp-2 text-xs text-white/50">{preview.description}</p>}
      </div>
    </a>
  );
};

export default LinkPreview;
