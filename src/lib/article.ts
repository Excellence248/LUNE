/*
 * Articles: their types, and the simple Markdown they are written in. The text is turned into plain data here and
 * drawn with React elements (ArticleBody), so nothing a writer types can ever become HTML or run on the page.
 */
export interface ArticleAuthor { username: string; display_name?: string | null; avatar_url?: string | null; wallet_address?: string | null }
export interface ArticleSummary {
  id: string; user_id: string; title: string; subtitle: string; cover_url: string | null; words: number; excerpt?: string;
  updated_at: string; published_at: string | null; edited_at: string | null; removed_at: string | null;
  author: ArticleAuthor; likes: number; liked: boolean;
  /** In USDC; null is free. `bought`: the reader paid for it. Both absent until the site's database has them. */
  price?: number | null; bought?: boolean; saved?: boolean;
}
/** `locked`: only the opening is here; the rest comes once it is paid for. */
export interface Article extends ArticleSummary { body: string; locked?: boolean }
export interface ArticleStats { title: string; published_at: string | null; price: number | null; readers: number; finished: number; likes: number; saves: number; sales: number; earned: number; days: { day: string; readers: number }[] }
export interface ArticlePage { available: boolean; can_write: boolean; items: ArticleSummary[]; hasMore: boolean }

export const TITLE_MAX = 150;
export const SUBTITLE_MAX = 300;
export const BODY_MAX = 60_000;
export const MIN_WORDS = 20;
export const PRICE_MIN = 1;
export const PRICE_MAX = 100;
export const money = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

export type Inline =
  | { kind: 'text' | 'code'; text: string }
  | { kind: 'bold' | 'italic' | 'strike'; children: Inline[] }
  | { kind: 'link'; href: string; children: Inline[] };

export type Block =
  | { kind: 'heading'; level: 2 | 3; content: Inline[] }
  | { kind: 'paragraph' | 'quote'; lines: Inline[][] }
  | { kind: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { kind: 'code'; text: string }
  | { kind: 'image'; src: string; caption: string }
  | { kind: 'divider' };

// Every length is capped, so a page full of stray marks can't make a reader's browser work for minutes.
const INLINE = /`([^`\n]{1,500})`|\[([^\]\n]{1,300})\]\((https?:\/\/[^\s()<>"]{1,1500}(?:\([^\s()<>"]{0,200}\)[^\s()<>"]{0,200})?)\)|\*\*(?=\S)([^\n]{1,600}?\S|\S)\*\*|~~(?=\S)([^\n]{1,600}?)~~|(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]{1,600})\*(?!\*)|(?<![\p{L}\p{N}_])_(?=[^\s_])([^_\n]{1,600})_(?![\p{L}\p{N}_])|(https?:\/\/[^\s<>"]{1,1500}[^\s<>"'.,:;!?)\]*_])/gu;
const IMAGE = /^!\[([^\]\n]{0,300})\]\((\/api\/media\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\)$/;

export const parseInline = (text: string, depth = 0): Inline[] => {
  if (!text) return [];
  if (depth > 3) return [{ kind: 'text', text }];
  const out: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) out.push({ kind: 'text', text: text.slice(at, match.index) });
    at = match.index + match[0].length;
    const [, code, label, href, bold, strike, star, under, url] = match;
    if (code !== undefined) out.push({ kind: 'code', text: code });
    else if (href !== undefined) out.push({ kind: 'link', href, children: parseInline(label, 4) });
    else if (bold !== undefined) out.push({ kind: 'bold', children: parseInline(bold, depth + 1) });
    else if (strike !== undefined) out.push({ kind: 'strike', children: parseInline(strike, depth + 1) });
    else if (url !== undefined) out.push({ kind: 'link', href: url, children: [{ kind: 'text', text: url }] });
    else out.push({ kind: 'italic', children: parseInline(star ?? under, depth + 1) });
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
};

const HEADING = /^(#{1,4})\s+(\S.*)$/;
const BULLET = /^\s{0,3}[-*•]\s+(\S.*)$/;
const NUMBER = /^\s{0,3}(\d{1,4})[.)]\s+(\S.*)$/;
const DIVIDER = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const starts = (line: string) => HEADING.test(line) || BULLET.test(line) || NUMBER.test(line) || DIVIDER.test(line) || /^>/.test(line) || /^```/.test(line) || IMAGE.test(line.trim());

export const parseArticle = (body: string): Block[] => {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^```/.test(line)) {
      const code: string[] = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    const image = IMAGE.exec(line.trim());
    if (image) { blocks.push({ kind: 'image', caption: image[1].trim(), src: image[2] }); i++; continue; }
    if (DIVIDER.test(line)) { blocks.push({ kind: 'divider' }); i++; continue; }
    const heading = HEADING.exec(line);
    if (heading) { blocks.push({ kind: 'heading', level: heading[1].length <= 2 ? 2 : 3, content: parseInline(heading[2]) }); i++; continue; }
    if (line.startsWith('>')) {
      const quote: Inline[][] = [];
      for (; i < lines.length && lines[i].startsWith('>'); i++) quote.push(parseInline(lines[i].replace(/^>\s?/, '')));
      blocks.push({ kind: 'quote', lines: quote });
      continue;
    }
    const ordered = NUMBER.exec(line);
    if (ordered || BULLET.test(line)) {
      const pattern = ordered ? NUMBER : BULLET;
      const items: Inline[][] = [];
      for (; i < lines.length; i++) {
        const item = pattern.exec(lines[i]);
        if (!item) break;
        items.push(parseInline(item[item.length - 1]));
      }
      blocks.push({ kind: 'list', ordered: !!ordered, start: ordered ? Number(ordered[1]) : 1, items });
      continue;
    }
    const paragraph: Inline[][] = [];
    do { paragraph.push(parseInline(lines[i])); i++; } while (i < lines.length && lines[i].trim() && !starts(lines[i]));
    blocks.push({ kind: 'paragraph', lines: paragraph });
  }
  return blocks;
};

const bare = (body: string) => body.replace(/!\[[^\]\n]{0,300}\]\([^)\n]{0,200}\)?/g, ' ').replace(/\[([^\]\n]{0,300})\]\([^)\n]{0,1700}\)/g, '$1');

/** Words a reader sees (the server counts the same way). */
export const countWords = (body: string) => (bare(body).match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;

export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));

/** The opening words without Markdown marks, for a card. */
export const plainExcerpt = (body: string, length = 180) => {
  const text = bare(body).replace(/^(?:#{1,4}|>|\s*[-*•]|\s*\d+[.)])\s+/gm, '').replace(/\*\*|~~|`+|^(?:-{3,}|\*{3,})$/gm, '').replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length).replace(/\s+\S*$/, '')}…` : text;
};

export const articleLink = (id: string) => `${window.location.origin}/articles/${id}`;

/** The id in a link to one of this site's own articles, or null. */
export const articleIdIn = (url: string): string | null => {
  try {
    const { origin, pathname } = new URL(url);
    return origin === window.location.origin ? /^\/articles\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/.exec(pathname)?.[1] ?? null : null;
  } catch { return null; }
};
