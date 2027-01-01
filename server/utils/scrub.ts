import { createHash } from 'node:crypto';

/*
 * Turns an error into something safe to keep: what broke and where, never who it happened to or what they were
 * doing. No server import, so it can be tested on its own (tests/errors.test.ts).
 */
export const scrub = (text: string, max: number) => text
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
  .replace(/\b(?:https?|wss?|postgres(?:ql)?):\/\/[^\s'"()<>]+/gi, url => {
    try { const { origin, protocol, pathname } = new URL(url); return /^(?:https?|wss?):$/.test(protocol) ? `${origin}${pathname}` : '<address>'; } catch { return '<address>'; }
  })
  .replace(/[^\s@'"<>()]+@[^\s@'"<>()]+\.[^\s@'"<>()]+/g, '<email>')
  .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<id>')
  .replace(/\/(profile|messages)\/[^/\s?#'"]+/g, '/$1/<name>')
  .replace(/\beyJ[A-Za-z0-9_.-]{10,}/g, '<token>')
  .replace(/(?<![\w/.-])[A-Za-z0-9+_=-]{32,}(?![\w/.-])/g, '<key>')
  .slice(0, max);

/** The same bug groups together even when numbers, built file names or line numbers differ between versions. */
export const fingerprint = (source: string, message: string, stack: string) => {
  const frame = stack.split('\n').find(line => /^\s*at |@/.test(line)) ?? '';
  const shape = `${source}|${message.replace(/\d+/g, '#')}|${frame.replace(/-[A-Za-z0-9_-]{8}\.(?:m?js)/g, '.js').replace(/\d+/g, '#').trim()}`;
  return createHash('sha1').update(shape).digest('hex').slice(0, 20);
};

/** Things that go wrong on the visitor's side and say nothing about Lune: a browser extension, a lost connection. */
const NOISE = /ResizeObserver loop|^Script error\.?$|extension:\/\/|Load failed|Failed to fetch|NetworkError|The network connection was lost|AbortError|operation was aborted|play\(\) request was interrupted|NotAllowedError|Non-Error promise rejection/i;
export const isNoise = (message: string, stack: string) => !message.trim() || NOISE.test(message) || /(?:chrome|moz|safari-web)-extension:\/\//.test(stack);
