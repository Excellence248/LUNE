import { useEffect, useState } from 'react';

export type WalletName = 'Phantom' | 'Solflare';

export interface SolanaPublicKey {
  toBase58: () => string;
}

export interface SolanaWallet {
  publicKey: SolanaPublicKey | null;
  isConnected?: boolean;
  connect: () => Promise<{ publicKey: SolanaPublicKey } | void>;
  disconnect: () => Promise<void>;
  signMessage: (message: Uint8Array, display?: 'utf8' | 'hex') => Promise<Uint8Array | { signature: Uint8Array }>;
  signTransaction?: (transaction: unknown) => Promise<{ serialize: () => Uint8Array }>;
  on?: (event: 'accountChanged' | 'disconnect', listener: (key?: SolanaPublicKey | null) => void) => void;
  removeListener?: (event: 'accountChanged' | 'disconnect', listener: (key?: SolanaPublicKey | null) => void) => void;
}

type WalletWindow = Window & {
  phantom?: { solana?: SolanaWallet };
  solana?: SolanaWallet & { isPhantom?: boolean };
  solflare?: SolanaWallet & { isSolflare?: boolean };
};

export const WALLETS: { name: WalletName; url: string }[] = [
  { name: 'Phantom', url: 'https://phantom.com/download' },
  { name: 'Solflare', url: 'https://www.solflare.com/download/' },
];

export const getSolanaWallet = (name: WalletName): SolanaWallet | undefined => {
  const browser = window as WalletWindow;
  if (name === 'Phantom') return browser.phantom?.solana ?? (browser.solana?.isPhantom ? browser.solana : undefined);
  return browser.solflare;
};

/**
 * Wallet extensions and in-app browsers add their wallet to the page a moment after it loads, so a check made
 * once at the wrong moment says "not detected" even though it is there. This keeps looking for a few seconds.
 */
export const useInstalledWallets = (active = true) => {
  const [installed, setInstalled] = useState<WalletName[]>([]);
  useEffect(() => {
    if (!active) return;
    let tries = 0;
    const look = () => {
      const found = WALLETS.filter(wallet => !!getSolanaWallet(wallet.name)).map(wallet => wallet.name);
      setInstalled(current => (current.length === found.length && current.every((name, index) => name === found[index]) ? current : found));
      return found.length === WALLETS.length;
    };
    if (look()) return;
    const timer = window.setInterval(() => { if (look() || ++tries >= 12) window.clearInterval(timer); }, 500);
    return () => window.clearInterval(timer);
  }, [active]);
  return installed;
};

/** Phones have no browser extensions: the way in is to open this page inside the wallet's own browser. */
export const isMobileBrowser = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent);

/** Where "Phantom isn't here" should lead: the wallet app opening this page on a phone, the download page otherwise. */
export const walletAction = (wallet: { name: WalletName; url: string }) => {
  if (!isMobileBrowser()) return { href: wallet.url, label: `Get ${wallet.name}`, newTab: true };
  const page = encodeURIComponent(window.location.href);
  const origin = encodeURIComponent(window.location.origin);
  const href = wallet.name === 'Phantom'
    ? `https://phantom.app/ul/browse/${page}?ref=${origin}`
    : `https://solflare.com/ul/v1/browse/${page}?ref=${origin}`;
  return { href, label: `Open in ${wallet.name}`, newTab: false };
};

export const shortWalletAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** What went wrong with a wallet, in words a member can act on (wallets report errors in very different ways). */
export const walletErrorMessage = (error: unknown): string => {
  const e = error as { code?: unknown; message?: unknown; name?: unknown } | null;
  const message = typeof e?.message === 'string' ? e.message : '';
  const code = typeof e?.code === 'number' ? e.code : null;
  if (code === 4001 || /reject|denied|declin|cancel|closed|User rejected/i.test(message) || e?.name === 'WalletConnectionError') return 'You cancelled in your wallet. Nothing was sent.';
  if (code === -32002 || /already pending/i.test(message)) return 'Your wallet already has a request open. Open it and approve or cancel, then try again.';
  if (/insufficient lamports|attempt to debit an account but found no record|0x1\b/i.test(message)) return 'Your wallet needs a little SOL (about 0.002) to pay the Solana network fee.';
  if (/blockhash not found|block height exceeded|expired/i.test(message)) return 'The approval took too long and expired. Nothing was charged: please try again.';
  if (/failed to fetch|networkerror|load failed/i.test(message)) return 'Could not reach the network. Check your connection and try again.';
  return message || 'The wallet request could not be completed. Please try again.';
};
