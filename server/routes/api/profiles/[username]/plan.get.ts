import { defineHandler } from 'nitro';
import { HTTPError, getRouterParam } from 'nitro/h3';
import { sql } from '../../../../utils/db';
import { subscriptionsReady, viewerIdOf } from '../../../../utils/subscriptions';

// A member's subscription plan as the visitor sees it: whether they take subscribers, the monthly price, how many
// subscribe, and (for a signed-in visitor) whether they are subscribed and until when. Guests can read it.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const username = getRouterParam(event, 'username', { decode: true }) ?? '';
  if (!username || username.length > 64) throw new HTTPError('Profile not found', { status: 404 });
  if (!(await subscriptionsReady())) return { available: false, offered: false };
  const [creator] = await sql`select id from public.profiles where lower(username) = lower(${username})`;
  if (!creator) throw new HTTPError('Profile not found', { status: 404 });
  const viewer = await viewerIdOf(event);
  const [[plan], [count], [mine], [rules]] = await Promise.all([
    sql`select price_usdc::float as price, active from public.creator_plans where creator_id = ${creator.id}`,
    sql`select count(*)::int as n from public.subscriptions where creator_id = ${creator.id} and expires_at > now()`,
    viewer ? sql`select expires_at from public.subscriptions where subscriber_id = ${viewer} and creator_id = ${creator.id} and expires_at > now()` : Promise.resolve([undefined]),
    sql`select fee_percent::float as fee, period_days from public.subscription_rules()`,
  ]);
  return { available: true, offered: !!plan?.active, price: plan?.price ?? null, subscribers: count.n, subscribed: (mine?.expires_at as string | undefined) ?? null, feePercent: rules.fee as number, periodDays: rules.period_days as number };
});
