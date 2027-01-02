import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Languages, Loader2 } from 'lucide-react';
import { SettingsCard } from '@/components/lune/AccountSettings';
import { useWallet } from '@/context/WalletContext';
import { useFeatures } from '@/lib/features';
import { LANGUAGES, hasWords, languageName, looksForeign, setLanguage, translateText, useLanguage, type Translatable, type Translation } from '@/lib/translate';
import { showError } from '@/utils/toast';

/**
 * "Translate" under a post or reply that looks like another language, and the translation in its place once tapped.
 * `children` draws the text, so links and names keep working. `asked` goes up when Translate is chosen from a menu.
 */
const Translate = ({ kind, id, text, version, children, asked = 0, className = 'mt-1.5' }: { kind: Translatable; id: string; text: string; version?: string; children: (text: string) => ReactNode; asked?: number; className?: string }) => {
  const { user } = useWallet();
  const { translate } = useFeatures();
  const to = useLanguage();
  const [result, setResult] = useState<Translation | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setResult(null), [text, to]);
  const offered = !!user && translate && hasWords(text) && (!!result || busy || looksForeign(text, to));

  const run = async () => {
    if (result) { setResult(null); return; }
    setBusy(true);
    try { setResult(await translateText(kind, id, version)); } catch (cause) { showError(cause instanceof Error ? cause.message : 'The translation didn’t come through.'); } finally { setBusy(false); }
  };
  const lastAsked = useRef(asked);
  useEffect(() => { if (asked !== lastAsked.current) { lastAsked.current = asked; void run(); } });
  return (
    <>
      {children(result?.text ?? text)}
      {offered && (
        <button type="button" onClick={event => { event.stopPropagation(); void run(); }} disabled={busy} className={`${className} flex min-h-[1.75rem] items-center gap-1.5 text-[13px] font-medium text-white/50 hover:text-lune-300`}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Languages size={13} />}
          {result ? <>{result.source && `From ${languageName(result.source)} by Google · `}Show original</> : 'Translate'}
        </button>
      )}
    </>
  );
};

/** Which language posts and chats are translated into. */
export const LanguageSection = () => {
  const { translate } = useFeatures();
  const to = useLanguage();
  if (!translate) return null;
  return (
    <SettingsCard title="Translation" description="Tap Translate on a post, a reply or a chat message to read it in your language.">
      <label className="block text-sm font-medium">Translate into
        <select value={to} onChange={event => setLanguage(event.target.value)} className="lune-input mt-2 block h-12 w-full max-w-xs rounded-2xl px-4 text-base">
          {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <p className="mt-3 text-xs text-white/50">Translations are made by Google. Nothing is sent to Google until you tap Translate.</p>
    </SettingsCard>
  );
};

export default Translate;
