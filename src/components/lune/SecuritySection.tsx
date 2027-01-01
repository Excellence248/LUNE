import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { Check, Copy, Loader2, LogOut, ShieldCheck, Smartphone } from 'lucide-react';
import { renderSVG } from 'uqr';
import { SettingsCard } from '@/components/lune/AccountSettings';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { showError, showSuccess } from '@/utils/toast';

interface Device { id: string; device: string; created_at: string; last_seen_at: string; current: boolean }
interface Security { available: boolean; two_step: string | null; codes_left: number; sessions: Device[] }
type Task = 'on' | 'codes' | 'off';

const copy = async (text: string) => { if (await copyText(text)) showSuccess('Copied'); else showError('It could not be copied.'); };

/** Switching two-step sign-in on (key, then a first code, then backup codes), getting new backup codes, or switching it off. */
const TwoStepDialog = ({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone: () => void }) => {
  const [setup, setSetup] = useState<{ secret: string; link: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const started = useRef(false);
  const ask = useCallback((body: object) => api<{ secret: string; link: string; codes?: string[] }>('/api/me/security/two-step', { method: 'POST', body }), []);

  useEffect(() => {
    if (task !== 'on' || started.current) return;
    started.current = true;
    ask({ action: 'start' }).then(setSetup, cause => setError(cause instanceof Error ? cause.message : 'It could not be set up. Try again.'));
  }, [task, ask]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await ask({ action: task === 'on' ? 'confirm' : task, code: code.trim() });
      onDone();
      if (result.codes) setCodes(result.codes);
      else { showSuccess('Two-step sign-in is off.'); onClose(); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'That didn’t work. Try again.'); } finally { setBusy(false); }
  };

  const title = codes ? 'Save your backup codes' : { on: 'Set up two-step sign-in', codes: 'New backup codes', off: 'Switch off two-step sign-in' }[task];
  const text = codes ? 'Each one signs you in once if you lose your phone. Keep them somewhere safe: you won’t see them again.'
    : { on: 'After your password or wallet, Lune will also ask for a code from your phone.', codes: 'The old ones stop working. Confirm with a code first.', off: 'Your account will only need your password or wallet again. Confirm with a code first.' }[task];
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md" onInteractOutside={event => { if (codes) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{text}</DialogDescription></DialogHeader>
        {codes ? (
          <div className="space-y-4">
            <ul aria-label="Backup codes" className="grid grid-cols-2 gap-2 rounded-2xl bg-white/[0.05] p-4 text-center font-mono text-sm">{codes.map(item => <li key={item} className="selectable">{item}</li>)}</ul>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => void copy(codes.join('\n'))} className="h-11 flex-1 rounded-full"><Copy className="mr-2 h-4 w-4" />Copy all</Button>
              <Button type="button" onClick={onClose} className="glass-accent h-11 flex-1 rounded-full">I saved them</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={event => void submit(event)} className="space-y-4">
            {task === 'on' && (
              <ol className="space-y-5 text-sm">
                <li><span className="font-semibold">1. Get an authenticator app</span><span className="block text-white/60">Google Authenticator, Microsoft Authenticator, Authy and most password managers work.</span></li>
                <li>
                  <span className="font-semibold">2. Add Lune to it</span>
                  {setup ? (
                    <div className="mt-3 space-y-3">
                      <a href={setup.link} className="glass flex h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold sm:hidden"><Smartphone size={16} />Open my authenticator app</a>
                      {/* Drawn from the link in plain squares; nothing in it comes from anywhere but our own server. */}
                      <div role="img" aria-label="QR code for your authenticator app" className="mx-auto hidden w-44 rounded-2xl bg-[#fff] p-2 sm:block" dangerouslySetInnerHTML={{ __html: renderSVG(setup.link, { border: 1 }) }} />
                      <p className="text-white/60">Or type this key in:</p>
                      <div className="flex items-center gap-2 rounded-2xl bg-white/[0.05] py-1.5 pl-4 pr-1.5">
                        <code className="selectable min-w-0 flex-1 break-all text-[13px]">{setup.secret.match(/.{4}/g)?.join(' ')}</code>
                        <button type="button" aria-label="Copy the key" onClick={() => void copy(setup.secret)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10"><Copy size={16} /></button>
                      </div>
                    </div>
                  ) : !error && <span role="status" className="mt-2 flex items-center gap-2 text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Making your key…</span>}
                </li>
                <li><label htmlFor="two-step-code" className="font-semibold">3. Type the code it shows</label></li>
              </ol>
            )}
            <Input id="two-step-code" aria-label="Code from your app" autoFocus={task !== 'on'} value={code} onChange={event => setCode(event.target.value)} inputMode={task === 'on' ? 'numeric' : 'text'} autoComplete="one-time-code" autoCapitalize="none" maxLength={20} placeholder={task === 'on' ? '000000' : 'App code or backup code'} className="h-12 rounded-2xl text-center text-lg" />
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <Button type="submit" disabled={busy || code.trim().length < 6 || (task === 'on' && !setup)} className={task === 'off' ? 'h-12 w-full rounded-full bg-red-500/80 text-snow hover:bg-red-500' : 'glass-accent h-12 w-full rounded-full'}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{{ on: 'Switch on', codes: 'Get new codes', off: 'Switch off' }[task]}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

/** Two-step sign-in, and where this account is signed in. */
export const SecuritySection = () => {
  const { user, session } = useWallet();
  const [data, setData] = useState<Security | null>(null);
  const [failed, setFailed] = useState(false);
  const [task, setTask] = useState<Task | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => api<Security>('/api/me/security').then(next => { setData(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { if (user) void load(); }, [user?.id, load]);
  if (!user || !session) return null;

  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try { await work(); showSuccess(done); await load(); } catch (cause) { showError(cause instanceof Error ? cause.message : 'That could not be done. Please try again.'); } finally { setBusy(null); }
  };
  const signOutOthers = () => run('others', async () => {
    // Email sign-ins live with the sign-in service, wallet ones and remembered devices with Lune.
    if (session.kind === 'email') await api('/api/auth/revoke-other-sessions', { method: 'POST', body: {} });
    if (data?.available) await api('/api/me/security/sign-out', { method: 'POST', body: { others: true } });
  }, 'You’re signed out on every other device.');

  return (
    <SettingsCard title="Security" description="Keep other people out of your account.">
      {failed && !data && <p role="alert" className="text-sm text-red-300">Your security settings could not be loaded. <button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button></p>}
      {data?.available && (
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 gap-4">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${data.two_step ? 'bg-emerald-500/15 text-emerald-300' : 'bg-lune-500/15 text-lune-300'}`}><ShieldCheck size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-semibold">Two-step sign-in{data.two_step && <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300"><Check size={12} />On</span>}</p>
            <p className="text-sm text-white/55">{data.two_step ? <>Lune asks for a code when you sign in on a new device. {data.codes_left} backup {data.codes_left === 1 ? 'code' : 'codes'} left.</> : 'Someone with your password or wallet still can’t get in without your phone.'}</p>
          </div>
          </div>
          <div className="flex shrink-0 gap-2 pl-[3.75rem] sm:pl-0">
            {data.two_step ? <><Button variant="outline" onClick={() => setTask('codes')} className="h-10 rounded-full">New codes</Button><Button variant="outline" onClick={() => setTask('off')} className="h-10 rounded-full text-red-300">Switch off</Button></>
              : <Button onClick={() => setTask('on')} className="glass-accent h-10 rounded-full px-5">Set up</Button>}
          </div>
        </div>
      )}
      {!!data?.sessions.length && (
        <div className="mb-5">
          <h3 className="mb-2 text-sm font-semibold">Signed in with your wallet</h3>
          <ul className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08]">
            {data.sessions.map(item => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                <Smartphone size={18} aria-hidden className="shrink-0 text-white/50" />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{item.device || 'Unknown device'}</span><span className="block text-xs text-white/50">{item.current ? 'This device' : `Last used ${formatDistanceToNowStrict(new Date(item.last_seen_at))} ago`}</span></span>
                {!item.current && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run(item.id, () => api('/api/me/security/sign-out', { method: 'POST', body: { id: item.id } }), 'That device is signed out.')} className="h-9 rounded-full">{busy === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sign out'}</Button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(data?.available || session.kind === 'email') && (
        <div>
          <Button variant="outline" disabled={!!busy} onClick={() => void signOutOthers()} className="h-10 rounded-full">{busy === 'others' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut size={15} className="mr-2" />}Sign out on other devices</Button>
          <p className="mt-2 text-xs text-white/50">Useful if you lost a phone or used a shared computer. You stay signed in here.</p>
        </div>
      )}
      {task && <TwoStepDialog task={task} onClose={() => setTask(null)} onDone={() => void load()} />}
    </SettingsCard>
  );
};
