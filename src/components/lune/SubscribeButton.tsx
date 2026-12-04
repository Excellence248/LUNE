import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Crown, Loader2, PartyPopper } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useWallet } from '@/context/WalletContext';
import { api } from '@/lib/api';
import { subscribeTo, type PaymentStep } from '@/lib/crypto-payment';
import type { WalletName } from '@/lib/solana-wallet';
import { cn } from '@/lib/utils';

export interface Plan { available: boolean; offered: boolean; price: number | null; subscribers: number; subscribed: string | null; feePercent?: number; periodDays?: number }

const STEPS: Record<PaymentStep, string> = {
  connecting: 'Connecting to your wallet…',
  preparing: 'Preparing your subscription…',
  signing: 'Approve the payment in your wallet…',
  confirming: 'Waiting for the blockchain to confirm…',
};
const until = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** A creator's plan as the visitor sees it: loaded once, and refreshed after paying. */
export const useCreatorPlan = (username: string, enabled: boolean) => {
  const [plan, setPlan] = useState<Plan | null>(null);
  const reload = useCallback(async () => {
    try { setPlan(await api<Plan>(`/api/profiles/${encodeURIComponent(username)}/plan`)); } catch { setPlan(null); }
  }, [username]);
  useEffect(() => { if (enabled) void reload(); }, [enabled, reload]);
  return { plan, reload };
};

/**
 * "Subscribe · $5/month" on a creator's profile (when they take subscribers), or "Subscribed" with the end date.
 * Paying is 30 days at a time and doesn't renew by itself: pay again to continue.
 */
const SubscribeButton = ({ creatorId, name, plan, onChanged }: { creatorId: string; name: string; plan: Plan | null; onChanged: () => void }) => {
  const { user } = useWallet();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<PaymentStep | null>(null);
  const [error, setError] = useState('');
  const [paidUntil, setPaidUntil] = useState<string | null>(null);

  if (!plan?.available || (!plan.offered && !plan.subscribed) || plan.price === null) return null;
  const price = plan.price;
  const subscribed = !!plan.subscribed;
  const fee = plan.feePercent ?? 0;

  const pay = async (wallet: WalletName) => {
    if (step) return;
    setError('');
    try {
      const result = await subscribeTo(creatorId, wallet, setStep);
      setPaidUntil(result.expires_at ?? null);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The payment could not be completed. Nothing was charged unless your wallet says so.');
    } finally { setStep(null); }
  };

  return (
    <>
      <Button type="button" onClick={() => { setOpen(true); setPaidUntil(null); setError(''); }} disabled={!user || (!plan.offered && !subscribed)} title={!user ? 'Log in to subscribe' : undefined}
        className={cn('rounded-full', subscribed ? 'border border-lune-400/50 bg-lune-500/15 text-lune-200 hover:bg-lune-500/25' : 'lune-btn')}>
        {subscribed ? <Check className="mr-2 h-4 w-4" /> : <Crown className="mr-2 h-4 w-4" />}
        {subscribed ? 'Subscribed' : `Subscribe · $${price}/month`}
      </Button>
      <Dialog open={open} onOpenChange={next => { if (!next && !step) setOpen(false); }}>
        <DialogContent className="glass-strong max-w-sm rounded-3xl border-white/10 text-white backdrop-blur-2xl">
          <DialogHeader className="items-center space-y-3 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-lune-400/25 bg-lune-500/10 text-lune-200">{paidUntil ? <PartyPopper size={22} /> : <Crown size={22} />}</div>
            <DialogTitle className="font-display text-xl">{paidUntil ? 'You’re subscribed!' : subscribed ? `Renew ${name}` : `Subscribe to ${name}`}</DialogTitle>
            <DialogDescription className="leading-relaxed text-white/60">
              {paidUntil
                ? `Thank you for supporting ${name} 💜 You can read their subscribers-only posts until ${until(paidUntil)}.`
                : subscribed
                  ? `You’re subscribed until ${until(plan.subscribed as string)}. Paying now adds ${plan.periodDays ?? 30} more days.`
                  : `$${price} for ${plan.periodDays ?? 30} days. You can read ${name}’s subscribers-only posts and you get a supporter badge on your replies.`}
            </DialogDescription>
          </DialogHeader>
          {!paidUntil && (!user ? <p className="text-center text-sm text-white/50">Log in to subscribe.</p> : (
            <div className="space-y-4">
              {step ? (
                <p role="status" className="flex items-center justify-center gap-2 py-2 text-sm text-white/70"><Loader2 className="h-4 w-4 animate-spin" />{STEPS[step]}</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {(['Phantom', 'Solflare'] as WalletName[]).map(wallet => (
                    <Button key={wallet} variant="outline" onClick={() => void pay(wallet)} className="h-12 rounded-full border-white/15 bg-transparent">Pay ${price} with {wallet}</Button>
                  ))}
                </div>
              )}
              {error && <p role="alert" className="text-center text-sm text-red-300">{error}</p>}
              <p className="text-center text-[11px] leading-relaxed text-white/40">
                Paid in USDC from your Solana wallet. It does not renew by itself: pay again when it ends. Lune keeps {fee}% and passes the rest to {name}. Payments are final, and you also pay a tiny Solana network fee in SOL.
              </p>
            </div>
          ))}
          {paidUntil && <Button onClick={() => setOpen(false)} className="rounded-full">Close</Button>}
          {!paidUntil && !user && <Button asChild className="rounded-full"><Link to="/signin">Log in</Link></Button>}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default SubscribeButton;
