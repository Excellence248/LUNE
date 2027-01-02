import { createHash } from 'node:crypto';
import { HTTPError } from 'nitro/h3';
import { sql } from './db';

/*
 * Translation by Google Cloud (Basic, v2). Off until GOOGLE_TRANSLATE_API_KEY is set. Google's free allowance is
 * 500,000 characters a month; TRANSLATE_MONTHLY_CHARS (default 450,000) is where Lune stops, so it can't run up a bill.
 */
export const LANGUAGES = ['en', 'yo', 'ig', 'ha', 'fr', 'es', 'pt', 'de', 'it', 'nl', 'pl', 'ru', 'uk', 'tr', 'ar', 'fa', 'ur', 'hi', 'bn', 'id', 'ms', 'vi', 'th', 'ko', 'ja', 'zh-CN', 'zh-TW', 'sw', 'am', 'zu', 'xh', 'so', 'rw', 'ak', 'ln', 'af'];
export const MAX_CHARS = 5000;

export const translateReady = () => !!process.env.GOOGLE_TRANSLATE_API_KEY;
const monthlyCap = () => { const cap = Number(process.env.TRANSLATE_MONTHLY_CHARS); return Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 450_000; };

/** Google answers a few characters as HTML entities even for plain text. */
const plain = (text: string) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** `keep`: remember the result, for text anyone can read. Never for private messages. */
export const translate = async (text: string, lang: string, keep: boolean) => {
  const hash = createHash('sha256').update(text).digest('hex');
  if (keep) {
    const [known] = await sql`select source, body from public.translations where hash = ${hash} and lang = ${lang}`;
    if (known) return { text: known.body as string, source: known.source as string };
  }
  const size = [...text].length, cap = monthlyCap();
  // Counted before asking, in one step, so many people at once can't go past the limit together.
  const [room] = size <= cap ? await sql`
    insert into public.translation_usage (month, characters) values (date_trunc('month', now())::date, ${size})
    on conflict (month) do update set characters = translation_usage.characters + excluded.characters
      where translation_usage.characters + excluded.characters <= ${cap}
    returning characters` : [];
  if (!room) throw new HTTPError('Translations are used up for this month. They’re back on the 1st.', { status: 503 });
  const res = await fetch('https://translation.googleapis.com/language/translate/v2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': process.env.GOOGLE_TRANSLATE_API_KEY ?? '' },
    body: JSON.stringify({ q: text, target: lang, format: 'text' }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { data?: { translations?: { translatedText: string; detectedSourceLanguage?: string }[] }; error?: { message?: string } } | null;
  const result = data?.data?.translations?.[0];
  if (!res?.ok || !result) {
    await sql`update public.translation_usage set characters = greatest(0, characters - ${size}) where month = date_trunc('month', now())::date`;
    console.error('Translation', res?.status, data?.error?.message);
    throw new HTTPError('The translation didn’t come through. Try again in a moment.', { status: 502 });
  }
  const answer = { text: plain(result.translatedText), source: result.detectedSourceLanguage ?? '' };
  if (keep) await sql`insert into public.translations (hash, lang, source, body) values (${hash}, ${lang}, ${answer.source}, ${answer.text}) on conflict do nothing`;
  return answer;
};
