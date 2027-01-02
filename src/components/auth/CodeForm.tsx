import { useRef, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** The second step of signing in: a code from the authenticator app, or a backup code. Used by the app and the admin panel. */
const CodeForm = ({ onCode, onCancel }: { onCode: (code: string, remember: boolean) => Promise<void>; onCancel: () => void }) => {
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  const send = async (value: string) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await onCode(value, remember); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That didn’t work. Try again.');
      if (!backup) setCode('');
    } finally { pending.current = false; setBusy(false); }
  };
  const type = (value: string) => {
    if (backup) { setCode(value); return; }
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6) void send(digits);
  };

  return (
    <form onSubmit={(event: FormEvent) => { event.preventDefault(); void send(code); }} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="second-step">{backup ? 'Backup code' : '6-digit code'}</Label>
        <Input key={backup ? 'backup' : 'app'} id="second-step" autoFocus autoComplete="one-time-code" inputMode={backup ? 'text' : 'numeric'} autoCapitalize="none" spellCheck={false}
          value={code} onChange={event => type(event.target.value)} maxLength={backup ? 20 : 11} readOnly={busy} aria-invalid={!!error} aria-describedby={error ? 'second-step-error' : undefined}
          placeholder={backup ? 'xxxx-xxxx-xxxx' : '000000'} className={backup ? 'h-14 rounded-xl text-center text-lg' : 'h-14 rounded-xl text-center text-2xl tracking-[0.35em]'} />
      </div>
      <label className="flex items-center gap-2.5 text-sm text-white/70"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} className="h-5 w-5 accent-purple-500" />Don’t ask again on this device for 30 days</label>
      {error && <p id="second-step-error" role="alert" className="text-sm text-red-300">{error}</p>}
      <Button type="submit" disabled={busy || code.length < (backup ? 12 : 6)} className="h-12 w-full rounded-xl bg-lune-500 font-semibold text-snow hover:bg-lune-600">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Continue</Button>
      <div className="flex justify-between text-sm">
        <button type="button" onClick={() => { setBackup(!backup); setCode(''); setError(''); }} className="min-h-[2.75rem] text-lune-300 hover:underline">{backup ? 'Use your app instead' : 'Use a backup code'}</button>
        <button type="button" onClick={onCancel} className="min-h-[2.75rem] text-white/55 hover:text-white">Log out</button>
      </div>
    </form>
  );
};

export default CodeForm;
