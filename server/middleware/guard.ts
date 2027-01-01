import { defineHandler } from 'nitro';
import { HTTPError } from 'nitro/h3';
import { isCrossSiteWrite } from '../utils/requestGuard';

// Runs before every API route: a write that another website's page sent is refused, whichever route it aims at,
// so a new route is protected without having to remember this.
export default defineHandler((event) => {
  if (!event.url.pathname.startsWith('/api/')) return;
  if (isCrossSiteWrite(event.req.method, event.req.headers)) throw new HTTPError('Cross-site request blocked', { status: 403 });
});
