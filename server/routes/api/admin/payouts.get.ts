import { defineHandler } from 'nitro';
import { requirePermission } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { newsReady } from '../../../utils/ready';
import { subscriptionsReady } from '../../../utils/subscriptions';

// Creators who have earned from subscriptions or paid articles: what they earned, the fee Lune kept, what has been paid out and what
// is still owed, with the wallet to pay (their linked wallet). Most owed first.
export default defineHandler(async (event) => {
  await requirePermission(event, 'payout.manage');
  if (!(await subscriptionsReady())) return { available: false, items: [] };
  const articles = (await newsReady()) ? "or exists (select 1 from public.article_orders o where o.writer_id = p.id and o.status = 'paid')" : '';
  const items = await sql.query(
    `select p.id, p.username, p.display_name, p.wallet_address, e.earned::float, e.fee::float, e.paid_out::float, e.owed::float, e.subscribers
     from public.profiles p
     join lateral public.creator_earnings(p.id) e on true
     where exists (select 1 from public.subscription_orders o where o.creator_id = p.id and o.status = 'paid') ${articles}
     order by e.owed desc, p.username limit 200`);
  return { available: true, items };
});
