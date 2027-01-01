import { useSyncExternalStore } from 'react';
import { api } from '@/lib/api';

/** Languages to translate into, by their own names. Must match LANGUAGES in server/utils/translate.ts. */
export const LANGUAGES: [string, string][] = [
  ['en', 'English'], ['yo', 'Yorùbá'], ['ig', 'Igbo'], ['ha', 'Hausa'], ['fr', 'Français'], ['es', 'Español'], ['pt', 'Português'], ['de', 'Deutsch'], ['it', 'Italiano'], ['nl', 'Nederlands'],
  ['pl', 'Polski'], ['ru', 'Русский'], ['uk', 'Українська'], ['tr', 'Türkçe'], ['ar', 'العربية'], ['fa', 'فارسی'], ['ur', 'اردو'], ['hi', 'हिन्दी'], ['bn', 'বাংলা'], ['id', 'Bahasa Indonesia'],
  ['ms', 'Bahasa Melayu'], ['vi', 'Tiếng Việt'], ['th', 'ไทย'], ['ko', '한국어'], ['ja', '日本語'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['sw', 'Kiswahili'], ['am', 'አማርኛ'],
  ['zu', 'isiZulu'], ['xh', 'isiXhosa'], ['so', 'Soomaali'], ['rw', 'Kinyarwanda'], ['ak', 'Akan (Twi)'], ['ln', 'Lingála'], ['af', 'Afrikaans'],
];
const KEY = 'lune_language', ASKED = 'lune_chat_translate_ok';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

const phoneLanguage = () => {
  const tag = typeof navigator === 'undefined' ? 'en' : navigator.language;
  if (/^zh/i.test(tag)) return /tw|hk|hant/i.test(tag) ? 'zh-TW' : 'zh-CN';
  const short = tag.slice(0, 2).toLowerCase();
  return LANGUAGES.some(([code]) => code === short) ? short : 'en';
};
const listeners = new Set<() => void>();
let language = (() => { const saved = read(KEY); return saved && LANGUAGES.some(([code]) => code === saved) ? saved : phoneLanguage(); })();
export const setLanguage = (next: string) => { language = next; write(KEY, next); listeners.forEach(tell => tell()); };
export const useLanguage = () => useSyncExternalStore(tell => { listeners.add(tell); return () => listeners.delete(tell); }, () => language, () => language);
export const languageName = (code: string) => LANGUAGES.find(([known]) => known === code || known.slice(0, 2) === code)?.[1] ?? code.toUpperCase();

/** Private messages are only sent to be translated after the member has been told where they go. */
export const chatTranslateAllowed = () => read(ASKED) === '1';
export const allowChatTranslate = () => write(ASKED, '1');

export interface Translation { text: string; source: string }
export type Translatable = 'post' | 'reply' | 'message' | 'group';
const done = new Map<string, Translation>();
export const translateText = async (kind: Translatable, id: string, version = '') => {
  const key = `${kind}:${id}:${version}:${language}`;
  const known = done.get(key);
  if (known) return known;
  const result = await api<Translation>('/api/translate', { method: 'POST', body: { kind, id, to: language } });
  done.set(key, result);
  return result;
};

/** Worth offering: there are words, not just a link, a tag or an emoji. */
export const hasWords = (text: string) => /\p{L}{2,}/u.test(text.replace(/https?:\/\/\S+|[@#$][\p{L}\p{N}_]+/gu, ''));

const ENGLISH = new Set('the a an and or but if is are was were be been am i you he she it we they my your his her our their me him us them this that these those to of in on at for from with by as not no do does did have has had will would can could should just so what when how who why all more new get got out up now about there here than then like one'.split(' '));
const OTHER_SCRIPT = ['ru', 'uk', 'ar', 'fa', 'ur', 'hi', 'bn', 'th', 'ko', 'ja', 'zh-CN', 'zh-TW', 'am'];

/** A quick guess, made on the phone, at whether someone reading `to` needs this translated: by its letters, then by everyday English words. */
export const looksForeign = (text: string, to: string) => {
  const bare = text.replace(/https?:\/\/\S+|[@#$][\p{L}\p{N}_]+/gu, ' ');
  const letters = bare.match(/\p{L}/gu) ?? [];
  if (letters.length < 2) return false;
  const latin = letters.filter(letter => /\p{Script=Latin}/u.test(letter)).length * 2 > letters.length;
  if (latin === OTHER_SCRIPT.includes(to)) return true;
  if (!latin) return false;
  const words = bare.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 5) return false;
  const english = words.filter(word => ENGLISH.has(word)).length / words.length > 0.12;
  return to === 'en' ? !english : english;
};
