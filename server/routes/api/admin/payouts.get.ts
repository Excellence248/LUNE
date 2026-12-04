import { defineHandler } from 'nitro';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { subscriptionsReady } from '../../../utils/subscriptions';

// Creators who have earned from subscriptions: what they earned, the fee Lune kept, what has been paid out and what
// is still owed, with the wallet to pay (their linked wallet). Most owed first.
export default defineHandler(async (event) => {
  await requirePermission(event, 'payout.manage');
  if (!(await subscriptionsReady())) return { available: false, items: [] };
  const items = await sql`
    select p.id, p.username, p.display_name, p.wallet_address, e.earned::float, e.fee::float, e.paid_out::float, e.owed::float, e.subscribers
    from public.profiles p
    join lateral public.creator_earnings(p.id) e on true
    where exists (select 1 from public.subscription_orders o where o.creator_id = p.id and o.status = 'paid')
    order by e.owed desc, p.username limit 200`;
  return { available: true, items };
});
