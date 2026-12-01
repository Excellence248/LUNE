import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { checkSignature, isWalletAddress } from '../../../utils/wallet';

/*
 * Links a Solana wallet to an email account, so the member can receive tips and later sign in with either.
 *   { action: 'link', address, nonce, signature }  the wallet signs the same one-time message as wallet sign-in
 *   { action: 'unlink' }
 * Accounts created by wallet sign-in can't change their wallet: it is how they log in.
 */
interface Body { action?: unknown; address?: unknown; nonce?: unknown; signature?: unknown }

export default defineHandler(async (event) => {
  const viewer = await requireViewer(event);
  if (viewer.kind === 'wallet') throw new HTTPError('This account signs in with its wallet, so the wallet can’t be changed.', { status: 400 });
  const me = viewer.profile.id;
  await rateLimit('walletVerify', me);
  const body = ((await readBody<Body>(event)) ?? {}) as Body;

  if (body.action === 'unlink') {
    await sql`update public.profiles set wallet_address = null where id = ${me}`;
    return { address: null };
  }
  if (body.action !== 'link') throw new HTTPError('Unknown action.', { status: 400 });

  const { address, nonce, signature } = body;
  if (!isWalletAddress(address) || typeof nonce !== 'string' || typeof signature !== 'string') throw new HTTPError('Invalid request.', { status: 400 });
  const result = checkSignature(address, nonce, signature, event.req.headers.get('host') ?? 'lune');
  if (!result.nonceId) throw new HTTPError(result.error ?? 'The wallet signature could not be checked. Try again.', { status: 401 });
  const [used] = await sql`insert into public.wallet_nonces (nonce) values (${result.nonceId}) on conflict do nothing returning nonce`;
  if (!used) throw new HTTPError('This request was already used. Try again.', { status: 401 });

  const [owner] = await sql`select id from public.profiles where wallet_address = ${address}`;
  if (owner && owner.id !== me) throw new HTTPError('This wallet already belongs to another Lune account.', { status: 409 });
  try {
    await sql`update public.profiles set wallet_address = ${address} where id = ${me}`;
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new HTTPError('This wallet already belongs to another Lune account.', { status: 409 });
    throw error;
  }
  return { address };
});
