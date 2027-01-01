import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

export interface LinkPreview { url: string; title: string; description: string | null; image: string | null; site: string }

// Some sites (YouTube) put their preview tags ~850 KB into the page.
const MAX_BYTES = 1536 * 1024;
const TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;

// Addresses a preview must never reach: this server, the cloud's metadata service, private networks.
const privateV4 = (ip: string) => {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
};
/** The eight numbers of an IPv6 address in any spelling, or null. */
const expandV6 = (ip: string): number[] | null => {
  const address = ip.replace(/%.*$/, '');
  if (isIP(address) !== 6) return null;
  const plain = address.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) => `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`);
  const [head, tail] = plain.split('::').map(part => (part ? part.split(':').map(group => parseInt(group, 16)) : []));
  return tail ? [...head, ...Array<number>(8 - head.length - tail.length).fill(0), ...tail] : head;
};

export const isPrivateAddress = (ip: string): boolean => {
  if (isIP(ip) === 4) return privateV4(ip);
  const groups = expandV6(ip);
  if (!groups) return true; // not an address we can read: never fetch it
  // Only 2000::/3 is the public internet. Everything else is loopback, link-local, private, multicast, or an IPv4
  // address in disguise: "::ffff:127.0.0.1", which a URL rewrites to "::ffff:7f00:1", reaches this very server.
  if (groups[0] < 0x2000 || groups[0] > 0x3fff) return true;
  // 6to4 (2002::/16), Teredo (2001:0::/32) and documentation addresses (2001:db8::/32) can also lead to an IPv4 one.
  return groups[0] === 0x2002 || (groups[0] === 0x2001 && (groups[1] === 0 || groups[1] === 0x0db8));
};

// Resolves the host and refuses private addresses at connect time, so a DNS answer can't change in between.
const safeLookup = (hostname: string, options: object, callback: (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) => {
  dnsLookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some(entry => isPrivateAddress(entry.address))) return callback(Object.assign(new Error('Blocked address'), { code: 'EBLOCKED' }), '', 0);
    if ((options as { all?: boolean }).all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** Checks a URL someone posted is a public web page we may fetch. */
export const publicUrl = (raw: string): URL | null => {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== '443' && url.port !== '80') return null;
  // "localhost." with a dot at the end is the same name as "localhost".
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host) ? isPrivateAddress(host) : !host.includes('.') || /\.(local|internal|localhost)$/i.test(host) || host === 'localhost') return null;
  url.hash = '';
  return url;
};

const fetchPage = (url: URL, redirects = 0): Promise<{ url: URL; html: string }> => new Promise((resolve, reject) => {
  const client = url.protocol === 'https:' ? https : http;
  const request = client.get(url, {
    lookup: safeLookup as never,
    timeout: TIMEOUT_MS,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LunePreview/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Encoding': 'identity', 'Accept-Language': 'en' },
  }, response => {
    const status = response.statusCode ?? 0;
    if (status >= 300 && status < 400 && response.headers.location) {
      response.resume();
      const next = publicUrl(new URL(response.headers.location, url).toString());
      if (!next || redirects >= MAX_REDIRECTS) return reject(new Error('Bad redirect'));
      return fetchPage(next, redirects + 1).then(resolve, reject);
    }
    if (status !== 200 || !/text\/html|application\/xhtml/i.test(String(response.headers['content-type'] ?? ''))) {
      response.resume();
      return reject(new Error('Not a page'));
    }
    const chunks: Buffer[] = [];
    let size = 0;
    response.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      // The tags we need are in <head>; stop early on big pages.
      if (size >= MAX_BYTES || /<\/head>/i.test(chunk.toString('latin1'))) response.destroy();
    });
    const done = () => resolve({ url, html: Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8') });
    response.on('end', done);
    response.on('close', done);
    response.on('error', reject);
  });
  request.on('timeout', () => request.destroy(new Error('Timed out')));
  request.on('error', reject);
});

const decode = (text: string) => text
  .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
  .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Math.min(Number(dec), 0x10ffff)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

const metaContent = (html: string, keys: string[]) => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (!key || !keys.includes(key)) continue;
    const content = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    const value = content ? decode(content[1] ?? content[2] ?? '') : '';
    if (value) return value;
  }
  return null;
};

/** Fetches a page's title, description and picture (Open Graph / Twitter card tags, then <title>). */
export const fetchLinkPreview = async (target: URL): Promise<LinkPreview | null> => {
  const { url, html } = await fetchPage(target);
  const title = metaContent(html, ['og:title', 'twitter:title']) ?? decode(/<title[^>]*>([^<]{1,300})<\/title>/i.exec(html)?.[1] ?? '');
  if (!title) return null;
  const description = metaContent(html, ['og:description', 'twitter:description', 'description']);
  const rawImage = metaContent(html, ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']);
  let image: string | null = null;
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, url);
      // Only https pictures, so the page never loads insecure content.
      if (resolved.protocol === 'https:' && publicUrl(resolved.toString())) image = resolved.toString();
    } catch { /* ignore a broken picture address */ }
  }
  const site = metaContent(html, ['og:site_name']) ?? url.hostname.replace(/^www\./, '');
  return { url: target.toString(), title: title.slice(0, 200), description: description ? description.slice(0, 300) : null, image, site: site.slice(0, 80) };
};
