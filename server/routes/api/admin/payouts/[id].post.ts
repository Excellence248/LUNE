import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { requirePermission } from '../../../../utils/auth';
import { readAction, runAction, uuidParam } from '../../../../utils/admin';
import { sql } from '../../../../utils/db';

// Body: { amount, signature?, reason }. Records that you sent this creator `amount` USDC (from the treasury wallet, by
// hand). `reason` is the note kept with it. Can never be more than they are owed.
export default defineHandler(async (event) => {
  const admin = await requirePermission(event, 'payout.manage');
  const creator = uuidParam(getRouterParam(event, 'id'));
  const { reason, body } = await readAction(event);
  const amount = Number((body as { amount?: unknown }).amount);
  const signature = typeof (body as { signature?: unknown }).signature === 'string' ? (body as { signature: string }).signature.trim() : '';
  if (!Number.isFinite(amount)) throw new HTTPError('Enter the amount you sent, in USDC.', { status: 400 });
  await runAction(() => sql`select public.record_creator_payout(${admin.id}, ${creator}, ${amount}, ${signature}, ${reason})`);
  return { ok: true };
});
