import { defineHandler } from 'nitro';
import { deleteCookie, getCookie } from 'nitro/h3';
import { sql } from '../../../utils/db';
import { newsReady } from '../../../utils/ready';
import { WALLET_COOKIE, readWalletSession } from '../../../utils/wallet';

// Ends a wallet session, here and in the database, so a copied cookie is worth nothing either. Email sessions end
// through Neon Auth (/api/auth/sign-out).
export default defineHandler(async (event) => {
  const session = readWalletSession(getCookie(event, WALLET_COOKIE));
  deleteCookie(event, WALLET_COOKIE, { path: '/' });
  if (session?.sessionId && await newsReady()) await sql`delete from public.wallet_sessions where id = ${session.sessionId}`;
  return { ok: true };
});
