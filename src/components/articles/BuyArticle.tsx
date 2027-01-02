import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money, type Article } from '@/lib/article';
import { buyArticle, type PaymentStep } from '@/lib/crypto-payment';
import { displayNameOf } from '@/lib/names';
import type { WalletName } from '@/lib/solana-wallet';
import { showSuccess } from '@/utils/toast';

const STEPS: Record<PaymentStep, string> = {
  connecting: 'Connecting to your wallet…', preparing: 'Preparing your payment…', signing: 'Approve the payment in your wallet…', confirming: 'Waiting for the blockchain to confirm…',
};

/** Where the opening of a paid article stops: what it costs, and how to read the rest. */
const BuyArticle = ({ article, signedIn, onBought }: { article: Article; signedIn: boolean; onBought: () => void }) => {
  const [step, setStep] = useState<PaymentStep | null>(null);
  const [error, setError] = useState('');
  const price = money(article.price ?? 0);
  const pay = async (wallet: WalletName) => {
    if (step) return;
    setError('');
    setStep('connecting');
    try { await buyArticle(article.id, wallet, setStep); showSuccess('It’s yours. Enjoy the read.'); onBought(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The payment could not be completed. Nothing was charged unless your wallet says so.'); }
    finally { setStep(null); }
  };
  return (
    <section aria-labelledby="buy-title" className="mt-2">
      <div className="lune-card p-6 text-center sm:p-8">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-200"><Lock size={20} /></span>
        <h2 id="buy-title" className="mt-4 font-display text-2xl font-bold">Read the rest for {price}</h2>
        <p className="mx-auto mt-2 max-w-sm text-white/65">Pay once and keep it for good. Most of it goes to {displayNameOf(article.author)}.</p>
        {!signedIn ? <Button asChild className="glass-accent mt-6 h-12 rounded-full px-8"><Link to="/signin">Log in to buy</Link></Button>
          : step ? <p role="status" className="mt-6 flex h-12 items-center justify-center gap-2 text-sm text-white/70"><Loader2 className="h-4 w-4 animate-spin" />{STEPS[step]}</p>
            : <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">{(['Phantom', 'Solflare'] as WalletName[]).map((wallet, index) => <Button key={wallet} variant="outline" onClick={() => void pay(wallet)} className={index ? 'h-12 rounded-full px-6' : 'glass-accent h-12 rounded-full px-6'}>Pay with {wallet}</Button>)}</div>}
        {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
        <p className="mt-5 text-xs text-white/50">Paid in USDC from your Solana wallet, plus a tiny network fee in SOL. Payments are final.</p>
      </div>
    </section>
  );
};

export default BuyArticle;
