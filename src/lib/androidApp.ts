import { useCallback, useEffect, useState } from 'react';

/*
 * Inside the Lune Android app the website runs in the app's own browser view, and the app shows
 * notifications itself (it works on phones without Google services, like Huawei). The app adds a small
 * `window.LuneAndroid` object so the site can show the phone's notification switch instead of the
 * browser's, which doesn't exist there. Everywhere else this is null.
 */
interface LuneAndroidBridge {
  notificationsEnabled(): boolean;
  requestNotifications(): void;
  openNotificationSettings(): void;
  batteryRestricted(): boolean;
  openBatterySettings(): void;
  version(): string;
  /** Since app 3.0.1: the phone's clipboard and share sheet (the app's browser view has neither). */
  copyText?(text: string): void;
  share?(text: string, url: string): void;
}

export const androidApp = (): LuneAndroidBridge | null =>
  typeof window !== 'undefined' ? ((window as unknown as { LuneAndroid?: LuneAndroidBridge }).LuneAndroid ?? null) : null;

/** The app's notification state, refreshed when you come back from the phone's settings. */
export const useAndroidNotifications = () => {
  const app = androidApp();
  const read = useCallback(() => ({
    enabled: !!app && app.notificationsEnabled(),
    batteryRestricted: !!app && app.batteryRestricted(),
  }), [app]);
  const [state, setState] = useState(read);
  useEffect(() => {
    if (!app) return;
    const refresh = () => setState(read());
    // The app fires this after the permission dialog closes; visibility covers coming back from Settings.
    window.addEventListener('lune-android-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.removeEventListener('lune-android-changed', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [app, read]);
  return { app, ...state };
};
