import { definePlugin } from 'nitro';
import { recordError } from '../utils/errorReports';

// Notes every unexpected server error for the admin panel. Refusals the app makes on purpose (a wrong code, a missing
// page, a service that isn't set up) are HTTPErrors with their own message, and are not errors to fix.
export default definePlugin(nitro => {
  nitro.hooks.hook('error', (error, context) => {
    const { status = 500, unhandled, cause } = error as Error & { status?: number; unhandled?: boolean; cause?: unknown };
    if (status < 500 || (!unhandled && error.name === 'HTTPError')) return;
    const real = cause instanceof Error ? cause : error;
    const req = context?.event?.req;
    const saving = recordError({ source: 'server', message: `${real.name}: ${real.message}`, stack: real.stack, place: req ? `${req.method} ${new URL(req.url).pathname}` : '' })
      .catch(failure => console.error('Error report', failure));
    (req as { waitUntil?: (promise: Promise<unknown>) => void } | undefined)?.waitUntil?.(saving);
  });
});
