import { defineHandler } from 'nitro';
import { HTTPError, getQuery } from 'nitro/h3';
import { clientIp, rateLimit } from '../../utils/limits';
import { fetchLinkPreview, publicUrl, type LinkPreview } from '../../utils/linkPreview';

// ?url=https://… → { preview: { url, title, description, image, site } | null }
// The card shown under a post that contains a link. Answers are cached by Vercel's CDN for a day (an hour when
// the page had no preview), so each link is fetched rarely. Private and internal addresses are never fetched.
const memory = new Map<string, { at: number; preview: LinkPreview | null }>();

export default defineHandler(async (event) => {
  const raw = String(getQuery(event).url ?? '');
  const url = raw.length <= 2000 ? publicUrl(raw) : null;
  if (!url) throw new HTTPError('Invalid link.', { status: 400 });
  const key = url.toString();
  const reply = (preview: LinkPreview | null) => new Response(JSON.stringify({ preview }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=3600, s-maxage=${preview ? 86400 : 3600}, stale-while-revalidate=86400` },
  });
  const cached = memory.get(key);
  if (cached && Date.now() - cached.at < 3600_000) return reply(cached.preview);
  await rateLimit('linkPreview', clientIp(event));
  const preview = await fetchLinkPreview(url).catch(() => null);
  if (memory.size > 500) memory.clear();
  memory.set(key, { at: Date.now(), preview });
  return reply(preview);
});
