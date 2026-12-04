import { defineHandler } from 'nitro';
import { HTTPError, readBody } from 'nitro/h3';
import { requireAdultViewer, requireViewer } from '../../../utils/auth';
import { sql } from '../../../utils/db';
import { rateLimit } from '../../../utils/limits';
import { splitPrice } from '../../../utils/split';
import { subscriptionsReady } from '../../../utils/subscriptions';

// GET: your creator page: how close you are to the unlock bar, your plan, who subscribes, what you've earned and been paid.
// POST { active, price? }: switch your plan on (at a price in USDC a month), change its price, or pause it.
// Switching on needs the bar (followers and likes), a linked wallet to be paid to, and a price in the allowed range.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  if (!(await subscriptionsReady())) {
    await requireViewer(event);
    return { available: false };
  }
  if (event.req.method === 'POST') {
    const { profile } = await requireAdultViewer(event);
    await rateLimit('profile', profile.id);
    const body = ((await readBody<{ active?: unknown; price?: unknown }>(event)) ?? {}) as { active?: unknown; price?: unknown };
    if (typeof body.active !== 'boolean') throw new HTTPError('Send { active: true | false, price }.', { status: 400 });
    const price = body.price == null ? null : Math.round(Number(body.price) * 100) / 100;
    if (body.active && (price === null || !Number.isFinite(price))) throw new HTTPError('Choose a price in USDC.', { status: 400 });
    try {
      await sql`select public.set_creator_plan(${profile.id}, ${price}, ${body.active})`;
    } catch (error) {
      if ((error as { code?: string }).code === '23514') throw new HTTPError((error as Error).message, { status: 400 });
      throw error;
    }
  }
  const { profile } = await requireViewer(event);
  const [[rules], [progress], [plan], [earnings], [wallet], payouts, subscribers] = await Promise.all([
    sql`select * from public.subscription_rules()`,
    sql`select * from public.creator_progress(${profile.id})`,
    sql`select price_usdc::float as price, active from public.creator_plans where creator_id = ${profile.id}`,
    sql`select earned::float, fee::float, paid_out::float, owed::float, subscribers from public.creator_earnings(${profile.id})`,
    sql`select wallet_address from public.profiles where id = ${profile.id}`,
    sql`select amount_usdc::float as amount, signature, note, paid_at from public.creator_payouts where creator_id = ${profile.id} order by paid_at desc limit 20`,
    sql`select p.username, p.display_name, public.avatar_src(p) as avatar_url, s.expires_at
        from public.subscriptions s join public.profiles p on p.id = s.subscriber_id
        where s.creator_id = ${profile.id} and s.expires_at > now() order by s.expires_at desc limit 100`,
  ]);
  const feePercent = Number(rules.fee_percent);
  return {
    available: true,
    rules: { minFollowers: rules.min_followers, minLikes: rules.min_likes, feePercent, minPrice: Number(rules.min_price), maxPrice: Number(rules.max_price), periodDays: rules.period_days },
    progress: { followers: progress.followers, likes: progress.likes, eligible: progress.eligible },
    hasWallet: !!wallet?.wallet_address,
    plan: plan ?? null,
    // What a $-price turns into for the creator: shown while choosing a price.
    sample: { price: plan?.price ?? 5, ...splitPrice(plan?.price ?? 5, feePercent) },
    earnings, payouts, subscribers,
  };
});
