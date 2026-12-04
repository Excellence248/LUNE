-- Creator subscriptions. Additive. Run after 20261205_profile_bells.sql.
--
-- A member with enough followers and likes can switch on a monthly plan and set its price in USDC. Subscribers pay
-- Lune (the treasury wallet); Lune keeps a fee and owes the rest to the creator, who is paid out by an admin.
-- Subscribers can read the creator's "subscribers only" posts and get a supporter badge on their replies.
--
-- Hiding is done here, in the database: public.post_json() now blanks a subscribers-only post for everyone, and only
-- public.post_json_v(post, viewer) shows it, to its author and to current subscribers. So any place that was not
-- updated shows a locked post as locked, never the content.

begin;

-- ---------------------------------------------------------------- the rules, in one place
-- The unlock bar, the price range, Lune's fee and the length of a subscription. Change them here.
create function public.subscription_rules() returns table (min_followers int, min_likes int, fee_percent numeric, min_price numeric, max_price numeric, period_days int)
language sql immutable as $$ select 500, 2000, 10::numeric, 1::numeric, 100::numeric, 30 $$;

-- ---------------------------------------------------------------- plans, subscriptions, orders, payouts
create table public.creator_plans (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  price_usdc numeric(8, 2) not null check (price_usdc >= 1 and price_usdc <= 100),
  -- Off = no new subscribers (current ones keep what they paid for).
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subscriptions (
  subscriber_id uuid not null references public.profiles(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (subscriber_id, creator_id),
  check (subscriber_id <> creator_id)
);
create index subscriptions_creator on public.subscriptions (creator_id, expires_at desc);

-- One payment for 30 days. The price and the fee split are fixed when the order is made.
create table public.subscription_orders (
  reference text primary key check (reference ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  subscriber_id uuid not null references public.profiles(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  amount_usdc numeric(12, 2) not null check (amount_usdc > 0),
  fee_percent numeric(5, 2) not null check (fee_percent >= 0 and fee_percent < 100),
  fee_usdc numeric(12, 2) not null check (fee_usdc >= 0),
  creator_usdc numeric(12, 2) not null check (creator_usdc > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  signature text unique check (signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,100}$'),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (amount_usdc = fee_usdc + creator_usdc),
  check ((status = 'paid') = (signature is not null and paid_at is not null))
);
create index subscription_orders_creator on public.subscription_orders (creator_id, status, paid_at desc);
create index subscription_orders_subscriber on public.subscription_orders (subscriber_id, created_at desc);

-- What admins have sent creators (by hand, from the treasury wallet). owed = earned - paid out.
create table public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  amount_usdc numeric(12, 2) not null check (amount_usdc > 0),
  signature text unique check (signature is null or signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,100}$'),
  note text not null default '' check (char_length(note) <= 300),
  paid_by uuid,
  paid_at timestamptz not null default now()
);
create index creator_payouts_creator on public.creator_payouts (creator_id, paid_at desc);

insert into public.permissions (name, description) values ('payout.manage', 'See what creators are owed and record payouts');
insert into public.role_permissions (role, permission) values ('admin', 'payout.manage');

-- ---------------------------------------------------------------- subscribers-only posts
alter table public.posts add column subscribers_only boolean not null default false;
-- Plain first posts only: no community, thread, quote or repost.
alter table public.posts add constraint posts_subscribers_only_plain check (
  not subscribers_only or (community_id is null and thread_root_id is null and quote_of is null and post_type is distinct from 'repost'));

create function public.is_subscribed(subscriber uuid, creator uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.subscriptions where subscriber_id = subscriber and creator_id = creator and expires_at > now());
$$;

-- Can this person read this post? (True for everything that isn't subscribers-only, and for a post that doesn't exist.)
create function public.can_view_post(post uuid, viewer uuid) returns boolean language sql stable as $$
  select coalesce((select not p.subscribers_only or p.user_id = viewer or public.is_subscribed(viewer, p.user_id) from public.posts p where p.id = post), true);
$$;

-- ---------------------------------------------------------------- how a post is shown
-- The full post, exactly as post_json was before (the quote of a subscribers-only post is blanked).
create or replace function public.post_json_full(po public.posts) returns jsonb language sql stable as $$
  select to_jsonb(po) || jsonb_build_object(
    'profiles', (select public.author_json(a) from public.profiles a where a.id = po.user_id),
    'likes', coalesce((select jsonb_agg(jsonb_build_object('user_id', l.user_id, 'kind', l.kind)) from public.likes l where l.post_id = po.id), '[]'::jsonb),
    'reposts', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id)) from public.reposts r where r.post_id = po.id), '[]'::jsonb),
    'replies', coalesce((select jsonb_agg(public.reply_json(rp) order by rp.created_at, rp.id) from public.replies rp where rp.post_id = po.id), '[]'::jsonb),
    'images', case
      when cardinality(po.image_urls) > 0 then to_jsonb(po.image_urls)
      when coalesce(po.image_url, '') <> '' then jsonb_build_array(po.image_url)
      else '[]'::jsonb end,
    'thread_count', (select count(*)::int from public.posts t where t.thread_root_id = po.id),
    'community', (select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name) from public.communities c where c.id = po.community_id),
    'quote', (
      select jsonb_build_object(
        'id', q.id, 'user_id', q.user_id, 'content', case when q.subscribers_only then '' else left(q.content, 600) end, 'created_at', q.created_at,
        'images', case when q.subscribers_only then '[]'::jsonb when cardinality(q.image_urls) > 0 then to_jsonb(q.image_urls) when coalesce(q.image_url, '') <> '' then jsonb_build_array(q.image_url) else '[]'::jsonb end,
        'profiles', (select public.author_json(a) from public.profiles a where a.id = q.user_id))
      from public.posts q where q.id = po.quote_of),
    'quote_count', (select count(*)::int from public.posts qp where qp.quote_of = po.id),
    'poll', (
      select jsonb_build_object(
        'options', to_jsonb(pl.options), 'closes_at', pl.closes_at,
        'votes', coalesce((select jsonb_agg(jsonb_build_object('user_id', v.user_id, 'option', v.option)) from public.poll_votes v where v.post_id = pl.post_id), '[]'::jsonb))
      from public.polls pl where pl.post_id = po.id),
    'views', coalesce((select pv.views from public.post_views pv where pv.post_id = po.id), 0)
  );
$$;

-- What anyone without access sees of a subscribers-only post: that it exists, who made it and when. Nothing else.
create function public.post_json_locked(po public.posts) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'id', po.id, 'user_id', po.user_id, 'created_at', po.created_at, 'post_type', 'post',
    'content', '', 'images', '[]'::jsonb, 'video_url', null, 'subscribers_only', true, 'locked', true,
    'profiles', (select public.author_json(a) from public.profiles a where a.id = po.user_id),
    'likes', '[]'::jsonb, 'reposts', '[]'::jsonb, 'replies', '[]'::jsonb,
    'thread_count', 0, 'quote_count', 0, 'views', 0);
$$;

-- Everything that calls post_json (and was not updated to say who is looking) sees a locked post as locked.
create or replace function public.post_json(po public.posts) returns jsonb language sql stable as $$
  select case when po.subscribers_only then public.post_json_locked(po) else public.post_json_full(po) end;
$$;

-- The post as `viewer` may see it: in full for its author and for current subscribers.
create function public.post_json_v(po public.posts, viewer uuid) returns jsonb language sql stable as $$
  select case when po.subscribers_only and (po.user_id = viewer or public.is_subscribed(viewer, po.user_id))
    then public.post_json_full(po) else public.post_json(po) end;
$$;

-- A reply, now flagged when its author is a current subscriber of the post's author (their supporter badge).
create or replace function public.reply_json(r public.replies) returns jsonb language sql stable as $$
  select to_jsonb(r) || jsonb_build_object(
    'profiles', (select public.author_json(a) from public.profiles a where a.id = r.user_id),
    'likes', coalesce((select jsonb_agg(jsonb_build_object('user_id', l.user_id)) from public.reply_likes l where l.reply_id = r.id), '[]'::jsonb),
    'reply_to_username', (select a.username from public.replies p join public.profiles a on a.id = p.user_id where p.id = r.parent_id),
    'supporter', exists (select 1 from public.posts pp join public.subscriptions s on s.creator_id = pp.user_id and s.subscriber_id = r.user_id and s.expires_at > now() where pp.id = r.post_id)
  );
$$;

-- ---------------------------------------------------------------- creators
-- How close a member is to the unlock bar.
create function public.creator_progress(creator uuid) returns table (followers int, likes int, min_followers int, min_likes int, eligible boolean) language sql stable as $$
  with r as (select * from public.subscription_rules()),
  f as (select count(*)::int as n from public.follows where following_id = creator),
  l as (select count(*)::int as n from public.likes x join public.posts p on p.id = x.post_id where p.user_id = creator and x.user_id <> creator)
  select f.n, l.n, r.min_followers, r.min_likes, (f.n >= r.min_followers and l.n >= r.min_likes) from f, l, r;
$$;

-- Switch a plan on, change its price, or pause it. Switching on needs the unlock bar and a linked wallet (to be paid).
-- Pausing is always allowed.
create function public.set_creator_plan(creator uuid, price numeric, on_off boolean) returns void language plpgsql as $$
declare
  rules record;
  progress record;
begin
  select * into rules from public.subscription_rules();
  if not on_off then
    update public.creator_plans set active = false, updated_at = now() where creator_id = creator;
    return;
  end if;
  select * into progress from public.creator_progress(creator);
  if not progress.eligible then
    raise exception 'You need % followers and % likes on your posts to offer a plan (you have % and %).', rules.min_followers, rules.min_likes, progress.followers, progress.likes using errcode = 'check_violation';
  end if;
  if price is null or price < rules.min_price or price > rules.max_price then
    raise exception 'Choose a price from % to % USDC a month.', rules.min_price, rules.max_price using errcode = 'check_violation';
  end if;
  if (select wallet_address from public.profiles where id = creator) is null then
    raise exception 'Link a Solana wallet first (Wallet page), so you can be paid.' using errcode = 'check_violation';
  end if;
  insert into public.creator_plans (creator_id, price_usdc, active) values (creator, round(price, 2), true)
  on conflict (creator_id) do update set price_usdc = excluded.price_usdc, active = true, updated_at = now();
end;
$$;

-- ---------------------------------------------------------------- paying
-- Starts a 30-day subscription order at the creator's current price, with Lune's fee worked out now.
create function public.create_subscription_order(buyer uuid, creator uuid, ref text) returns table (amount numeric) language plpgsql as $$
declare
  plan public.creator_plans;
  rules record;
  fee numeric;
begin
  select * into rules from public.subscription_rules();
  if buyer = creator then
    raise exception 'You can’t subscribe to yourself.' using errcode = 'check_violation';
  end if;
  select * into plan from public.creator_plans where creator_id = creator and active;
  if plan.creator_id is null then
    raise exception 'This member isn’t taking subscribers right now.' using errcode = 'check_violation';
  end if;
  if public.is_blocked_between(buyer, creator) or public.is_suspended(creator) then
    raise exception 'You can’t subscribe to this account.' using errcode = '42501';
  end if;
  fee := round(plan.price_usdc * rules.fee_percent / 100, 2);
  insert into public.subscription_orders (reference, subscriber_id, creator_id, amount_usdc, fee_percent, fee_usdc, creator_usdc)
  values (ref, buyer, creator, plan.price_usdc, rules.fee_percent, fee, plan.price_usdc - fee);
  return query select plan.price_usdc;
end;
$$;

-- Marks an order paid (after the server has checked the transaction on-chain) and gives or extends the subscription.
-- Renewing early adds 30 days to what is left. Returns the new end date.
create function public.confirm_subscription_order(ref text, buyer uuid, sig text) returns timestamptz language plpgsql as $$
declare
  o public.subscription_orders;
  rules record;
  ends timestamptz;
begin
  select * into rules from public.subscription_rules();
  update public.subscription_orders set status = 'paid', signature = sig, paid_at = now()
  where reference = ref and subscriber_id = buyer and status = 'pending' returning * into o;
  if o.reference is null then
    raise exception 'Order is not pending' using errcode = 'no_data_found';
  end if;
  insert into public.subscriptions (subscriber_id, creator_id, expires_at)
  values (buyer, o.creator_id, now() + make_interval(days => rules.period_days))
  on conflict (subscriber_id, creator_id) do update
    set expires_at = greatest(now(), public.subscriptions.expires_at) + make_interval(days => rules.period_days)
  returning expires_at into ends;
  return ends;
end;
$$;

-- ---------------------------------------------------------------- money owed
create function public.creator_earnings(creator uuid) returns table (earned numeric, fee numeric, paid_out numeric, owed numeric, subscribers int) language sql stable as $$
  with e as (select coalesce(sum(creator_usdc), 0) as earned, coalesce(sum(fee_usdc), 0) as fee from public.subscription_orders where creator_id = creator and status = 'paid'),
       p as (select coalesce(sum(amount_usdc), 0) as paid from public.creator_payouts where creator_id = creator),
       s as (select count(*)::int as n from public.subscriptions where creator_id = creator and expires_at > now())
  select e.earned, e.fee, p.paid, e.earned - p.paid, s.n from e, p, s;
$$;

-- Records that an admin sent a creator some of what they are owed (never more than that).
create function public.record_creator_payout(admin uuid, creator uuid, amount numeric, sig text, why text) returns void language plpgsql as $$
declare
  owed numeric;
begin
  perform public.require_permission(admin, 'payout.manage');
  select e.owed into owed from public.creator_earnings(creator) e;
  if amount is null or amount <= 0 or round(amount, 2) <> amount then
    raise exception 'Enter an amount in USDC (up to 2 decimals).' using errcode = 'check_violation';
  end if;
  if amount > owed then
    raise exception 'That is more than they are owed (% USDC).', owed using errcode = 'check_violation';
  end if;
  insert into public.creator_payouts (creator_id, amount_usdc, signature, note, paid_by) values (creator, amount, nullif(sig, ''), coalesce(why, ''), admin);
end;
$$;

-- ---------------------------------------------------------------- publishing a subscribers-only post
-- One post, created and locked in a single step, so there is no moment where it could be seen unlocked.
-- Only a creator whose plan is switched on can do it.
create function public.create_subscribers_post(creator uuid, parts jsonb) returns uuid language plpgsql as $$
declare
  new_id uuid;
begin
  if not exists (select 1 from public.creator_plans where creator_id = creator and active) then
    raise exception 'Switch on your subscription plan first.' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(parts) <> 'array' or jsonb_array_length(parts) <> 1 then
    raise exception 'A subscribers-only post is a single post.' using errcode = 'check_violation';
  end if;
  new_id := public.create_post_thread(creator, null, parts);
  update public.posts set subscribers_only = true where id = new_id;
  return new_id;
end;
$$;

commit;
