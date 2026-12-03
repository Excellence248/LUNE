import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useWallet } from '@/context/WalletContext';
import { showError } from '@/utils/toast';

export type PushState = 'checking' | 'unsupported' | 'unavailable' | 'blocked' | 'off' | 'on';

// What we last learned, shared by every page: opening a new page starts from it instead of from
// "checking", so the banner doesn't flash on and off.
let known: PushState | null = null;

const toKey = (base64: string) => {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, char => char.charCodeAt(0));
};

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Registers the service worker that shows notifications while the app is closed. */
export const registerServiceWorker = () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
};

/** Notifications for this device: whether they work here, whether they are on, and how to switch them. */
export const usePush = () => {
  const { user } = useWallet();
  const userId = user?.id;
  const [state, setStateRaw] = useState<PushState>(() => (supported() ? known ?? 'checking' : 'unsupported'));
  const setState = useCallback((next: PushState) => { known = next; setStateRaw(next); }, []);
  const [busy, setBusy] = useState(false);

  const current = useCallback(async () => {
    const registration = await navigator.serviceWorker.ready;
    return { registration, subscription: await registration.pushManager.getSubscription() };
  }, []);

  // Work out the state, and tie a device that is already subscribed to whoever is signed in now.
  useEffect(() => {
    if (!supported()) return;
    let active = true;
    (async () => {
      const info = await api<{ enabled: boolean }>('/api/push/key').catch(() => null);
      if (!active) return;
      if (!info?.enabled) { setState('unavailable'); return; }
      if (Notification.permission === 'denied') { setState('blocked'); return; }
      const { subscription } = await current().catch(() => ({ subscription: null }));
      if (!active) return;
      if (subscription && Notification.permission === 'granted') {
        setState('on');
        if (userId) void api('/api/push/subscribe', { method: 'POST', body: subscription.toJSON() }).catch(() => undefined);
      } else setState('off');
    })();
    return () => { active = false; };
  }, [userId, current, setState]);

  const enable = useCallback(async () => {
    if (!supported() || busy) return false;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { setState(permission === 'denied' ? 'blocked' : 'off'); return false; }
      const { key } = await api<{ key: string }>('/api/push/key');
      const { registration, subscription } = await current();
      const created = subscription ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
      await api('/api/push/subscribe', { method: 'POST', body: created.toJSON() });
      setState('on');
      return true;
    } catch (error) {
      // Chrome's push needs Google Play services: phones without them (newer Huawei, for one) fail here.
      const name = (error as { name?: string })?.name;
      showError(name === 'AbortError' || name === 'NotSupportedError'
        ? 'This phone can’t receive app notifications: its browser has no push service (often a phone without Google Play services). You’ll still see everything inside Lune.'
        : `Notifications couldn’t be turned on${error instanceof Error && error.message ? `: ${error.message}` : '.'}`);
      setState('off');
      return false;
    } finally { setBusy(false); }
  }, [busy, current, setState]);

  const disable = useCallback(async () => {
    if (!supported() || busy) return;
    setBusy(true);
    try {
      const { subscription } = await current();
      if (subscription) {
        await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: subscription.endpoint } }).catch(() => undefined);
        await subscription.unsubscribe();
      }
      setState('off');
    } finally { setBusy(false); }
  }, [busy, current, setState]);

  return { state, busy, enable, disable };
};
