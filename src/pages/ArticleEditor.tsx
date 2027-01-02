import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bold, Code, Heading2, Heading3, Image as ImageIcon, Italic, Link2, List, ListOrdered, Loader2, Minus, Newspaper, Quote, X, type LucideIcon } from 'lucide-react';
import ArticleBody from '@/components/articles/ArticleBody';
import { EmptyState } from '@/components/lune/Brand';
import Layout from '@/components/lune/Layout';
import Segmented from '@/components/lune/Segmented';
import { PostListSkeleton } from '@/components/lune/Skeletons';
import { BadgeSeal } from '@/components/lune/VerifiedBadge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useBadge } from '@/context/BadgesContext';
import { useSocial } from '@/context/SocialContext';
import { useWallet } from '@/context/WalletContext';
import { api, uploadImage } from '@/lib/api';
import { BODY_MAX, MIN_WORDS, PRICE_MAX, PRICE_MIN, SUBTITLE_MAX, TITLE_MAX, articleLink, countWords, readingMinutes, type Article, type ArticlePage } from '@/lib/article';
import { useFeatures } from '@/lib/features';
import { PICTURE_TYPES, prepareImage } from '@/lib/images';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';

interface Draft { title: string; subtitle: string; cover_url: string | null; body: string }
const BLANK: Draft = { title: '', subtitle: '', cover_url: null, body: '' };
type Saving = 'saved' | 'waiting' | 'saving' | 'failed';

const same = (a: Draft, b: Draft) => a.title === b.title && a.subtitle === b.subtitle && a.cover_url === b.cover_url && a.body === b.body;
// What you typed is also kept on this device until the server has it, so a dropped connection or a closed tab loses nothing.
const backupKey = (userId: string, id: string) => `lune:article:${userId}:${id}`;
const readBackup = (key: string): Draft | null => {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Draft> | null;
    return value && typeof value.title === 'string' && typeof value.subtitle === 'string' && typeof value.body === 'string' ? { title: value.title, subtitle: value.subtitle, body: value.body, cover_url: value.cover_url ?? null } : null;
  } catch { return null; }
};
const writeBackup = (key: string, draft: Draft | null) => { try { if (draft) localStorage.setItem(key, JSON.stringify(draft)); else localStorage.removeItem(key); } catch { /* private mode or full */ } };

/** A text box that grows with what is in it, so the page scrolls instead of the box. */
const Growing = ({ value, className, boxRef, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; boxRef?: React.RefObject<HTMLTextAreaElement> }) => {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = boxRef ?? own;
  const fit = useCallback(() => {
    const box = ref.current;
    if (!box) return;
    // Measuring collapses the box for a moment; putting the scroll back stops the page jumping while you type.
    const top = window.scrollY;
    box.style.height = '0px';
    box.style.height = `${box.scrollHeight}px`;
    if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
  }, [ref]);
  useLayoutEffect(fit, [value, fit]);
  useEffect(() => { window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }, [fit]);
  return <textarea ref={ref} value={value} rows={1} className={cn('block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-white/35', className)} {...props} />;
};

/** "" is free. */
const amount = (price: string) => (price.trim() ? Number(price) : null);
const priceOk = (price: string) => { const value = amount(price); return value === null || (/^\d+(\.\d{1,2})?$/.test(price.trim()) && value >= PRICE_MIN && value <= PRICE_MAX); };

/** What readers pay for the whole article. Gold ticks only; the server checks it again. */
const PriceField = ({ price, onChange, disabled }: { price: string; onChange: (price: string) => void; disabled: boolean }) => (
  <div className="rounded-2xl bg-white/[0.06] px-4 py-3">
    <label className="flex items-center justify-between gap-4">
      <span className="text-sm"><span className="block font-semibold">Price in USDC</span><span className="text-white/60">Leave it empty for free. With a price, everyone sees the opening and pays once for the rest.</span></span>
      <input value={price} onChange={event => onChange(event.target.value.replace(',', '.'))} disabled={disabled} inputMode="decimal" maxLength={6} placeholder="Free" aria-invalid={!priceOk(price)} className="lune-input h-11 w-24 shrink-0 rounded-xl px-3 text-center text-base" />
    </label>
    {!priceOk(price) && <p role="alert" className="mt-2 text-sm text-red-300">Choose a price from ${PRICE_MIN} to ${PRICE_MAX}.</p>}
  </div>
);

const Editor = ({ start, articleId, published, price: startPrice }: { start: Draft; articleId: string | null; published: boolean; price: number | null }) => {
  const navigate = useNavigate();
  const { user } = useWallet();
  const { publish: post, refreshFeed } = useSocial();
  const userId = user!.id;
  const id = useRef(articleId);
  const restored = useRef(readBackup(backupKey(userId, articleId ?? 'new')));
  const [draft, setDraft] = useState<Draft>(() => restored.current ?? start);
  const latest = useRef(draft);
  latest.current = draft;
  const onServer = useRef(start);
  const [saving, setSaving] = useState<Saving>(() => (same(draft, start) ? 'saved' : 'waiting'));
  const [saveError, setSaveError] = useState('');
  const [view, setView] = useState<'write' | 'preview'>('write');
  const [uploading, setUploading] = useState<'cover' | 'picture' | null>(null);
  const [asking, setAsking] = useState(false);
  const [toFeed, setToFeed] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [price, setPrice] = useState(startPrice === null ? '' : String(startPrice));
  const [publishError, setPublishError] = useState('');
  const gold = useBadge(user?.username) === 'gold';
  const canSell = useFeatures().news && (gold || startPrice !== null);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pickingFor = useRef<'cover' | 'picture'>('picture');
  const running = useRef<Promise<void> | null>(null);
  const done = useRef(false);

  const words = countWords(draft.body);
  const change = (part: Partial<Draft>) => setDraft(previous => ({ ...previous, ...part }));

  useEffect(() => { if (restored.current && !same(restored.current, start)) showSuccess('Brought back what you hadn’t saved'); }, [start]);

  /** Sends what is on screen. One request at a time; anything typed meanwhile goes in the next one. */
  const save = useCallback(async (extra?: { publish: boolean; price?: number | null }) => {
    while (running.current) await running.current.catch(() => undefined);
    const sending = latest.current;
    if (!extra && same(sending, onServer.current)) { setSaving('saved'); return; }
    const work = (async () => {
      setSaving('saving');
      if (!id.current) {
        const created = await api<{ id: string }>('/api/articles', { method: 'POST', body: sending });
        writeBackup(backupKey(userId, 'new'), null);
        id.current = created.id;
        // The address now names the draft, so a reload comes back to it. (Navigating would rebuild the page mid-sentence.)
        if (!done.current) window.history.replaceState(window.history.state, '', `/articles/${created.id}/edit`);
        if (extra) await api(`/api/articles/${created.id}`, { method: 'PATCH', body: extra });
      } else {
        await api(`/api/articles/${id.current}`, { method: 'PATCH', body: { ...sending, ...extra } });
      }
      onServer.current = sending;
      setSaveError('');
      if (same(latest.current, sending)) { writeBackup(backupKey(userId, id.current), null); setSaving('saved'); } else setSaving('waiting');
    })();
    running.current = work;
    try { await work; } catch (cause) {
      setSaving('failed');
      setSaveError(cause instanceof Error ? cause.message : 'Not saved');
      throw cause;
    } finally { running.current = null; }
  }, [userId]);

  // Keep a copy here at once; send a draft a moment after you stop typing. A published article is only changed by its
  // Update button, so readers never see a half-finished edit.
  useEffect(() => {
    if (same(draft, onServer.current)) return;
    writeBackup(backupKey(userId, id.current ?? 'new'), draft);
    setSaving('waiting');
    if (published) return;
    const timer = setTimeout(() => void save().catch(() => undefined), 1500);
    return () => clearTimeout(timer);
  }, [draft, published, save, userId]);

  // After a failed save, try again when the connection is back.
  useEffect(() => {
    const again = () => { if (!published) void save().catch(() => undefined); };
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [published, save]);

  // Leaving the page within the app: send the last words typed.
  useEffect(() => () => { const leaving = !done.current; done.current = true; if (leaving && !published) void save().catch(() => undefined); }, [published, save]);

  /** Types into the text box the way a person would, so Undo still works. */
  const insert = (text: string, from: number, to: number, select?: [number, number]) => {
    const area = box.current;
    if (!area) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(from, to);
    let typed = false;
    try { typed = document.execCommand('insertText', false, text); } catch { /* not supported */ }
    if (!typed) { area.setRangeText(text, from, to, 'end'); change({ body: area.value }); }
    // At once, not on the next frame: someone typing fast would otherwise have their first letters land in the wrong place.
    if (select) area.setSelectionRange(from + select[0], from + select[1]);
  };
  const wrap = (mark: string, placeholder: string) => {
    const area = box.current;
    if (!area) return;
    const { selectionStart: from, selectionEnd: to, value } = area;
    const chosen = value.slice(from, to);
    // Pressed again on the same words: take the marks off.
    if (chosen && value.slice(from - mark.length, from) === mark && value.slice(to, to + mark.length) === mark) return insert(chosen, from - mark.length, to + mark.length, [0, chosen.length]);
    const text = chosen || placeholder;
    insert(`${mark}${text}${mark}`, from, to, [mark.length, mark.length + text.length]);
  };
  const lines = (prefix: (index: number) => string, pattern: RegExp) => {
    const area = box.current;
    if (!area) return;
    const from = area.value.lastIndexOf('\n', area.selectionStart - 1) + 1;
    const after = area.value.indexOf('\n', area.selectionEnd);
    const to = after === -1 ? area.value.length : after;
    const rows = area.value.slice(from, to).split('\n');
    const on = rows.every(row => pattern.test(row));
    const text = rows.map((row, index) => (on ? row.replace(pattern, '') : prefix(index) + row.replace(/^(?:#{1,4}|>|[-*•]|\d+[.)])\s+/, ''))).join('\n');
    insert(text, from, to, [text.length, text.length]);
  };
  const addLink = () => {
    const area = box.current;
    if (!area) return;
    const { selectionStart: from, selectionEnd: to, value } = area;
    const text = value.slice(from, to) || 'link text';
    insert(`[${text}](https://)`, from, to, [text.length + 3, text.length + 11]);
  };
  const alone = (text: string, caret?: number) => {
    const area = box.current;
    if (!area) return;
    const at = area.selectionEnd;
    const before = area.value.slice(0, at);
    const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const where = lead.length + (caret ?? text.length + 2);
    insert(`${lead}${text}\n\n`, at, at, [where, where]);
  };

  const addPicture = async (file: File, into: 'cover' | 'picture') => {
    setUploading(into);
    try {
      const url = await uploadImage(await prepareImage(file));
      if (into === 'cover') change({ cover_url: url });
      else alone(`![](${url})`, 2);
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : 'That picture could not be added.');
    } finally { setUploading(null); }
  };
  const pick = (into: 'cover' | 'picture') => { pickingFor.current = into; picker.current?.click(); };
  const paste = (event: ClipboardEvent) => {
    const file = [...event.clipboardData.files].find(item => PICTURE_TYPES.includes(item.type));
    if (!file || uploading) return;
    event.preventDefault();
    void addPicture(file, 'picture');
  };

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
      const run = { b: () => wrap('**', 'bold text'), i: () => wrap('*', 'italic text'), k: addLink }[event.key.toLowerCase()];
      if (run) { event.preventDefault(); run(); }
      return;
    }
    // Enter inside a list starts the next item; Enter on an empty item ends the list.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      const area = event.currentTarget;
      const at = area.selectionStart;
      if (at !== area.selectionEnd) return;
      const from = area.value.lastIndexOf('\n', at - 1) + 1;
      const item = /^(\s{0,3})(?:([-*•])|(\d{1,4})([.)]))\s+(.*)$/.exec(area.value.slice(from, at));
      if (!item) return;
      event.preventDefault();
      if (!item[5].trim()) insert('\n', from, at);
      else insert(`\n${item[1]}${item[2] ?? `${Number(item[3]) + 1}${item[4]}`} `, at, at);
    }
  };

  const tools: [string, LucideIcon, () => void][] = [
    ['Heading', Heading2, () => lines(() => '## ', /^#{1,2}\s+/)],
    ['Smaller heading', Heading3, () => lines(() => '### ', /^#{3,4}\s+/)],
    ['Bold', Bold, () => wrap('**', 'bold text')],
    ['Italic', Italic, () => wrap('*', 'italic text')],
    ['Link', Link2, addLink],
    ['Quote', Quote, () => lines(() => '> ', /^>\s?/)],
    ['List', List, () => lines(() => '- ', /^[-*•]\s+/)],
    ['Numbered list', ListOrdered, () => lines(index => `${index + 1}. `, /^\d+[.)]\s+/)],
    ['Code', Code, () => wrap('`', 'code')],
    ['Divider', Minus, () => alone('---')],
  ];

  const repriced = canSell && published && amount(price) !== startPrice;
  const dirty = saving !== 'saved' || repriced;
  const askPublish = () => {
    if (!draft.title.trim()) return showError('Give your article a title first.');
    if (words < MIN_WORDS) return showError(`Write at least ${MIN_WORDS} words before publishing.`);
    setAsking(true);
  };
  const goLive = async () => {
    setPublishing(true);
    setPublishError('');
    try {
      await save({ publish: true, ...(canSell && amount(price) !== startPrice ? { price: amount(price) } : {}) });
      done.current = true;
      const address = id.current!;
      if (!published && toFeed) {
        try {
          await post([{ content: `${latest.current.title.trim()}\n\n${articleLink(address)}`, images: [] }]);
          void refreshFeed();
        } catch { showError('Your article is up, but it couldn’t be posted to your feed. You can share it from the article.'); }
      }
      showSuccess(published ? 'Your changes are live' : 'Your article is live');
      navigate(`/articles/${address}`, { replace: true });
      setAsking(false);
    } catch (cause) {
      const said = cause instanceof Error ? cause.message : 'It could not be published. Try again.';
      setPublishError(said);
      if (published) showError(said);
    } finally { setPublishing(false); }
  };

  const status = saving === 'failed' ? saveError : published ? (dirty ? 'Changes not live yet' : 'Live') : saving === 'saved' ? (id.current ? 'Draft saved' : 'New draft') : 'Saving…';

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex items-center gap-2">
        <Link to="/articles" aria-label="Back to articles" className="glass flex h-11 w-11 shrink-0 items-center justify-center rounded-full"><ArrowLeft size={18} /></Link>
        <p role="status" className={cn('min-w-0 flex-1 truncate px-2 text-sm', saving === 'failed' ? 'text-red-300' : 'text-white/60')}>{status}</p>
        {saving === 'failed' && !published && <button type="button" onClick={() => void save().catch(() => undefined)} className="h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-lune-200 hover:bg-white/10">Retry</button>}
        <button type="button" disabled={publishing || !!uploading || (published && (!dirty || !priceOk(price)))} onClick={published ? () => void goLive() : askPublish} className="lune-btn h-11 shrink-0 text-sm">{publishing && <Loader2 size={16} className="animate-spin" />}{published ? 'Update' : 'Publish'}</button>
      </div>

      <div className="kb-dock-parent edge-top sticky top-[calc(4rem+env(safe-area-inset-top))] z-30 -mx-4 space-y-2 px-4 py-2 md:mx-0 md:px-0 lg:top-[72px]">
        <Segmented label="Editor view" value={view} onChange={(next: 'write' | 'preview') => setView(next)} options={[['write', 'Write'], ['preview', 'Preview']] as ['write' | 'preview', string][]} className="sm:max-w-xs" />
        {view === 'write' && (
          <div role="toolbar" aria-label="Formatting" data-keep-keyboard className="kb-dock glass flex h-12 items-center gap-0.5 overflow-x-auto rounded-full px-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button type="button" aria-label="Add a picture" title="Add a picture" disabled={!!uploading} onClick={() => pick('picture')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lune-300 hover:bg-white/10 disabled:opacity-50">{uploading === 'picture' ? <Loader2 size={18} className="animate-spin" /> : <ImageIcon size={18} />}</button>
            {tools.map(([label, Icon, run]) => (
              // Keeps the text box focused (and a phone's keyboard open) while you tap a tool.
              <button key={label} type="button" aria-label={label} title={label} onMouseDown={event => event.preventDefault()} onClick={run} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"><Icon size={18} /></button>
            ))}
          </div>
        )}
      </div>
      <input ref={picker} type="file" accept={PICTURE_TYPES.join(',')} hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void addPicture(file, pickingFor.current); }} />

      {view === 'write' ? (
        <div className="pt-4">
          {draft.cover_url ? (
            <div className="relative mb-6">
              <img src={draft.cover_url} alt="Cover" className="aspect-[2/1] w-full rounded-3xl border border-white/10 object-cover" />
              <button type="button" onClick={() => change({ cover_url: null })} aria-label="Remove the cover" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-snow backdrop-blur-md"><X size={18} /></button>
            </div>
          ) : (
            <button type="button" disabled={!!uploading} onClick={() => pick('cover')} className="mb-6 flex h-24 w-full items-center justify-center gap-2 rounded-3xl border border-dashed border-white/20 text-sm font-medium text-white/60 transition-colors hover:border-lune-400/50 hover:text-white">
              {uploading === 'cover' ? <Loader2 size={18} className="animate-spin" /> : <ImageIcon size={18} />}{uploading === 'cover' ? 'Adding your cover…' : 'Add a cover picture'}
            </button>
          )}
          <Growing aria-label="Title" placeholder="Title" maxLength={TITLE_MAX} value={draft.title} onChange={event => change({ title: event.target.value.replace(/\n/g, ' ') })} className="font-display !text-[2rem] font-bold leading-[1.15] sm:!text-5xl sm:leading-[1.1]" />
          <Growing aria-label="Subtitle (optional)" placeholder="Subtitle (optional)" maxLength={SUBTITLE_MAX} value={draft.subtitle} onChange={event => change({ subtitle: event.target.value.replace(/\n/g, ' ') })} className="mt-3 !text-lg leading-relaxed text-white/75 sm:!text-xl" />
          <Growing boxRef={box} aria-label="Your article" placeholder="Tell your story…" maxLength={BODY_MAX} value={draft.body} onKeyDown={keys} onPaste={paste} onChange={event => change({ body: event.target.value })} className="mt-6 min-h-[45vh] !text-[1.0625rem] leading-[1.75] sm:!text-lg sm:leading-[1.8]" />
        </div>
      ) : (
        <div className="pt-6">
          {draft.cover_url && <img src={draft.cover_url} alt="" className="mb-7 max-h-[70vh] w-full rounded-3xl border border-white/10 object-cover" />}
          <h1 className="break-words font-display text-[2rem] font-bold leading-[1.15] sm:text-5xl sm:leading-[1.1]">{draft.title || 'Untitled'}</h1>
          {draft.subtitle && <p className="mt-4 break-words text-lg leading-relaxed text-white/65 sm:text-xl">{draft.subtitle}</p>}
          <div className="mt-8">{draft.body.trim() ? <ArticleBody body={draft.body} /> : <p className="text-white/50">Nothing written yet.</p>}</div>
        </div>
      )}
      <p className="mt-6 border-t border-white/10 pt-4 text-sm tabular-nums text-white/50">{words.toLocaleString()} {words === 1 ? 'word' : 'words'} · {readingMinutes(words)} min read{draft.body.length > BODY_MAX * 0.9 && ` · ${(BODY_MAX - draft.body.length).toLocaleString()} characters left`}</p>
      {canSell && published && <div className="mt-5"><PriceField price={price} onChange={setPrice} disabled={publishing} /></div>}

      <Dialog open={asking} onOpenChange={open => { if (!publishing) setAsking(open); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Publish this article?</DialogTitle>
            <DialogDescription>{amount(price) ? 'Everyone will see the opening of' : 'Everyone will be able to read'} “{draft.title.trim()}”. You can edit it or take it down later.</DialogDescription>
          </DialogHeader>
          <label className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.06] px-4 py-3">
            <span className="text-sm"><span className="block font-semibold">Post it to your feed too</span><span className="text-white/60">People can reply and repost there.</span></span>
            <Switch checked={toFeed} onCheckedChange={setToFeed} disabled={publishing} />
          </label>
          {canSell && <PriceField price={price} onChange={setPrice} disabled={publishing} />}
          {publishError && <p role="alert" className="text-sm text-red-300">{publishError}</p>}
          <DialogFooter className="gap-2">
            <button type="button" disabled={publishing} onClick={() => setAsking(false)} className="h-11 rounded-full px-5 text-sm font-semibold text-white/75 hover:bg-white/10">Keep writing</button>
            <button type="button" disabled={publishing || !priceOk(price)} onClick={() => void goLive()} className="lune-btn h-11 text-sm">{publishing && <Loader2 size={16} className="animate-spin" />}Publish</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/** /articles/new and /articles/:id/edit. Only for members with a tick; the server refuses everyone else too. */
const ArticleEditor = () => {
  const { id } = useParams();
  const { user } = useWallet();
  const [state, setState] = useState<{ start: Draft; published: boolean; price: number | null } | 'no-tick' | 'not-yours' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setState(null);
    setError('');
    void (async () => {
      try {
        const [page, article] = await Promise.all([api<ArticlePage>('/api/articles?feed=latest'), id ? api<Article>(`/api/articles/${encodeURIComponent(id)}`) : null]);
        if (!active) return;
        if (!page.available) setError('Articles aren’t available yet. Please try again soon.');
        else if (!page.can_write) setState('no-tick');
        else if (article && (article.user_id !== user?.id || article.removed_at)) setState('not-yours');
        else setState({ start: article ? { title: article.title, subtitle: article.subtitle, cover_url: article.cover_url, body: article.body } : BLANK, published: !!article?.published_at, price: article?.price ?? null });
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : 'The editor could not be opened.'); }
    })();
    return () => { active = false; };
  }, [id, user?.id]);

  return (
    <Layout>
      {error || state === 'no-tick' || state === 'not-yours' ? (
        <div className="lune-card mx-auto mt-6 max-w-lg">
          {state === 'no-tick' ? (
            <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
              <span className="flex -space-x-2 text-5xl"><BadgeSeal tier="blue" /><BadgeSeal tier="gold" /></span>
              <h1 className="font-display text-2xl font-bold">Articles need a tick</h1>
              <p className="max-w-sm text-white/65">Writing long-form articles is for members with a blue or gold tick. Anyone can read them.</p>
              <Link to="/premium" className="lune-btn h-11 text-sm">Get a tick</Link>
              <Link to="/articles" className="text-sm text-lune-300 hover:underline">Back to articles</Link>
            </div>
          ) : <EmptyState icon={Newspaper} title="Can’t open this">{error || 'This article isn’t yours to edit, or an admin took it down.'} <Link to="/articles" className="text-lune-300 hover:underline">Back to articles</Link></EmptyState>}
        </div>
      ) : state ? <Editor key={id ?? 'new'} start={state.start} articleId={id ?? null} published={state.published} price={state.price} /> : <div className="mx-auto max-w-2xl"><PostListSkeleton count={1} label="Opening the editor" /></div>}
    </Layout>
  );
};

export default ArticleEditor;
