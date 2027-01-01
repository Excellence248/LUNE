import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Newspaper, Radio } from 'lucide-react';
import { articleIdIn, plainExcerpt, readingMinutes, type Article } from '@/lib/article';
import { displayNameOf } from '@/lib/names';
import { spaceIdIn, startsLabel, type SpacePreview } from '@/lib/spaces/format';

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

// One of Lune's own articles: read from our own API, so the card is right at once and never fetched through the web.
const loadArticle = (url: string, id: string): Promise<Preview | null> =>
  fetch(`/api/articles/${id}`, { credentials: 'same-origin' })
    .then(response => (response.ok ? (response.json() as Promise<Article>) : null))
    .then(article => article && { url, title: article.title, description: article.subtitle || plainExcerpt(article.body), image: article.cover_url, site: `Article by ${displayNameOf(article.author)} · ${readingMinutes(article.words)} min read` })
    .catch(() => null);

// A Lune space: live, planned or over, from our own API too.
const loadSpace = (url: string, id: string): Promise<Preview | null> =>
  fetch(`/api/spaces/${id}`, { credentials: 'same-origin' })
    .then(response => (response.ok ? (response.json() as Promise<SpacePreview>) : null))
    .then(space => space && (space.state === 'over'
      ? { url, title: 'This space has ended', description: 'See what’s live on Lune now.', image: null, site: 'Lune Spaces' }
      : { url, title: space.title, description: `Hosted by @${space.hostName}`, image: null, site: space.state === 'live' ? `Live space · ${space.people} here` : `Space · ${startsLabel(space.startsAt)}` }))
    .catch(() => null);

// One request per link per visit, shared by every card that shows it.
const cache = new Map<string, Promise<Preview | null>>();
const load = (url: string) => {
  let pending = cache.get(url);
  if (!pending) {
    const article = articleIdIn(url);
    const space = spaceIdIn(url);
    pending = space ? loadSpace(url, space) : article ? loadArticle(url, article) : fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, { credentials: 'same-origin' })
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
  const article = articleIdIn(url), space = spaceIdIn(url);
  const inside = article ? `/articles/${article}` : space ? `/spaces/${space}` : null;
  const look = 'mt-3 block overflow-hidden rounded-2xl border border-white/10 transition-colors hover:border-lune-400/40 hover:bg-white/[0.02]';
  const card = (
    <>
      {image && (
        <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBrokenImage(true)}
          className="aspect-[1.91/1] w-full border-b border-white/10 bg-black/30 object-cover" />
      )}
      <div className="space-y-0.5 px-3.5 py-2.5">
        <p className="flex items-center gap-1 text-xs text-white/40">{article ? <Newspaper size={11} /> : space ? <Radio size={11} /> : <ExternalLink size={11} />}{preview.site}</p>
        <p className="line-clamp-2 text-sm font-semibold text-white/90">{preview.title}</p>
        {preview.description && <p className="line-clamp-2 text-xs text-white/50">{preview.description}</p>}
      </div>
    </>
  );
  return inside
    ? <Link to={inside} onClick={event => event.stopPropagation()} className={look}>{card}</Link>
    : <a href={url} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={event => event.stopPropagation()} className={look}>{card}</a>;
};

export default LinkPreview;
