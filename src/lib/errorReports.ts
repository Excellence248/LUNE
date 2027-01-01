/*
 * Tells the server when something breaks, so it can be fixed without anyone having to report it. Only the error and the
 * page it happened on are sent; the server strips names, addresses and links out (server/utils/scrub.ts).
 */
const sent = new Set<string>();
const MOST = 8; // per visit: a page stuck in a loop must not flood anything

export const reportError = (error: unknown, place = window.location.pathname) => {
  try {
    if (!import.meta.env.PROD && !(window as { luneReportErrors?: boolean }).luneReportErrors) return;
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    if (sent.size >= MOST || sent.has(message)) return;
    sent.add(message);
    void fetch('/api/errors', {
      method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.slice(0, 1000), stack: error instanceof Error ? (error.stack ?? '').slice(0, 4000) : '', place }),
    }).catch(() => undefined);
  } catch { /* reporting must never break anything itself */ }
};

export const watchErrors = () => {
  window.addEventListener('error', event => { if (event.error || event.message) reportError(event.error ?? event.message); });
  window.addEventListener('unhandledrejection', event => {
    // A refusal from our own server (ApiError) was an answer, not a crash.
    const reason = event.reason as { status?: unknown } | undefined;
    if (typeof reason?.status !== 'number') reportError(event.reason);
  });
};
