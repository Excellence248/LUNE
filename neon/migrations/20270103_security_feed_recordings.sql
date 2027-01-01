-- Two-step sign-in, sign-ins you can end, error reports, a feed that learns, translation, recorded spaces, and
-- saved / paid articles with reading stats. Additive. Run after 20270101_articles.sql (and 20270102_spaces.sql).
-- Without it the app keeps working as before; the new features just aren't shown.

begin;

do $$
begin
  if to_regclass('public.articles') is null then
    raise exception 'Apply 20270101_articles.sql first.';
  end if;
end;
$$;

-- ---------------------------------------------------------------- signing in
-- One row per device signed in with a wallet. Deleting it signs that device out at once.
-- (Email sign-ins are kept, and ended, by Neon Auth.)
create table public.wallet_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  device text not null default '' check (char_length(device) <= 80),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index wallet_sessions_profile on public.wallet_sessions (profile_id, last_seen_at desc);

-- To let someone back in who lost both their phone and their backup codes, after checking who they are:
--   delete from public.account_security where profile_id = '<their id>';
create table public.account_security (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  signed_out_before timestamptz,    -- wallet cookies and remembered devices from before this no longer count
  two_step_id uuid,                 -- changes each time two-step sign-in is switched on
  two_step_secret text,
  two_step_on timestamptz,          -- null until the first code was confirmed
  two_step_last bigint not null default 0 -- the last code used, so the same one can't be used twice
);
create table public.backup_codes (
  profile_id uuid not null references public.account_security(profile_id) on delete cascade,
  hash text not null,
  primary key (profile_id, hash)
);

-- ---------------------------------------------------------------- error reports
-- One row per kind of error, with how often it happened. Never says who it happened to.
create table public.app_errors (
  fingerprint text primary key check (char_length(fingerprint) <= 64),
  source text not null check (source in ('browser', 'server')),
  message text not null check (char_length(message) <= 500),
  stack text not null default '' check (char_length(stack) <= 4000),
  place text not null default '' check (char_length(place) <= 200),
  device text not null default '' check (char_length(device) <= 80),
  count int not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  fixed_at timestamptz -- cleared if it happens again
);
create index app_errors_recent on public.app_errors (last_seen desc);

-- ---------------------------------------------------------------- the For you feed
create table public.post_seen (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index post_seen_old on public.post_seen (seen_at);

-- "Show less like this".
create table public.feed_less (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

-- ---------------------------------------------------------------- translation
-- Public posts and replies, so the same text isn't paid for twice. Chat messages are never kept here.
create table public.translations (
  hash text not null,
  lang text not null,
  source text not null default '',
  body text not null,
  created_at timestamptz not null default now(),
  primary key (hash, lang)
);
create table public.translation_usage (
  month date primary key,
  characters bigint not null default 0
);

-- ---------------------------------------------------------------- recorded spaces
create table public.space_recordings (
  id uuid primary key default gen_random_uuid(),
  space_id text not null check (space_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  topic text,
  mime text not null check (mime in ('audio/webm', 'audio/mp4', 'audio/ogg')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,               -- null while it is still being recorded
  last_part_at timestamptz not null default now(),
  duration_ms int not null default 0,
  bytes int not null default 0,
  blob_url text,                      -- the whole file in Vercel Blob; otherwise it stays in the parts below
  plays int not null default 0
);
create unique index space_recordings_live on public.space_recordings (space_id) where ended_at is null;
create index space_recordings_recent on public.space_recordings (started_at desc) where ended_at is not null;
create index space_recordings_host on public.space_recordings (host_id);

create table public.space_recording_parts (
  recording_id uuid not null references public.space_recordings(id) on delete cascade,
  seq int not null check (seq >= 0),
  starts_at int not null,             -- where this part begins in the whole file
  size int not null,
  data bytea not null,
  primary key (recording_id, seq)
);

alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('suspend', 'reinstate', 'remove_post', 'remove_reply', 'grant_badge', 'revoke_badge', 'remove_community', 'remove_story', 'remove_message', 'appeal_overturned', 'appeal_upheld', 'remove_article', 'remove_recording', 'resolve_report', 'dismiss_report'));

-- Returns the recording's file in Blob, if it has one, so the server can delete it.
create function public.admin_remove_recording(admin uuid, recording uuid, why text) returns text language plpgsql as $$
declare
  r public.space_recordings;
begin
  perform public.require_permission(admin, 'content.remove_any');
  delete from public.space_recordings where id = recording returning * into r;
  if r.id is null then
    raise exception 'Recording not found' using errcode = 'no_data_found';
  end if;
  insert into public.admin_actions (admin_id, action, target_profile_id, target_id, reason, details)
  values (admin, 'remove_recording', r.host_id, r.id, why, jsonb_build_object('content', r.title, 'created_at', r.started_at));
  return r.blob_url;
end;
$$;

-- ---------------------------------------------------------------- articles: saved, read, paid
create table public.article_saves (
  user_id uuid not null references public.profiles(id) on delete cascade,
  article_id uuid not null references public.articles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, article_id)
);
create index article_saves_article on public.article_saves (article_id);

-- Who read what, so a reader counts once. Writers only ever see totals.
create table public.article_reads (
  article_id uuid not null references public.articles(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (article_id, user_id)
);
create index article_reads_when on public.article_reads (article_id, read_at);

-- null: free to read.
alter table public.articles add column price_usdc numeric(8, 2) check (price_usdc is null or (price_usdc >= 1 and price_usdc <= 100));

create table public.article_orders (
  reference text primary key check (reference ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  article_id uuid references public.articles(id) on delete set null,
  buyer_id uuid references public.profiles(id) on delete set null, -- a buyer leaving doesn't take the writer's earnings
  writer_id uuid not null references public.profiles(id) on delete cascade,
  amount_usdc numeric(12, 2) not null check (amount_usdc > 0),
  fee_percent numeric(5, 2) not null check (fee_percent >= 0 and fee_percent < 100),
  fee_usdc numeric(12, 2) not null check (fee_usdc >= 0),
  writer_usdc numeric(12, 2) not null check (writer_usdc > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  signature text unique check (signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,100}$'),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (amount_usdc = fee_usdc + writer_usdc),
  check ((status = 'paid') = (signature is not null and paid_at is not null))
);
create index article_orders_writer on public.article_orders (writer_id, status);
create index article_orders_bought on public.article_orders (article_id, buyer_id) where status = 'paid';

create function public.has_gold(member uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.user_badges b where b.user_id = member and b.tier = 'gold' and (b.expires_at is null or b.expires_at > now()));
$$;

create function public.bought_article(article uuid, member uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.article_orders o where o.article_id = article and o.buyer_id = member and o.status = 'paid');
$$;

-- As in 20270101, and now: only a gold tick with a wallet to be paid to can put a price on an article.
create or replace function public.guard_article() returns trigger language plpgsql as $$
declare
  rewritten boolean;
begin
  if new.price_usdc is not null and (tg_op = 'INSERT' or new.price_usdc is distinct from old.price_usdc) then
    if not public.has_gold(new.user_id) then
      raise exception 'Only members with a gold tick can sell articles.' using errcode = 'insufficient_privilege';
    end if;
    if (select wallet_address from public.profiles where id = new.user_id) is null then
      raise exception 'Link a Solana wallet first (Wallet page), so you can be paid.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if tg_op = 'INSERT' then
    if not public.has_tick(new.user_id) then
      raise exception 'Articles are for members with a blue or gold tick.' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  rewritten := (new.title, new.subtitle, new.cover_url, new.body) is distinct from (old.title, old.subtitle, old.cover_url, old.body);
  if (rewritten or (new.published_at is not null and old.published_at is null)) and not public.has_tick(new.user_id) then
    raise exception 'Articles are for members with a blue or gold tick.' using errcode = 'insufficient_privilege';
  end if;
  if rewritten then
    new.updated_at := now();
    if old.published_at is not null and new.published_at is not null then new.edited_at := now(); end if;
  end if;
  return new;
end;
$$;

-- Starts an order at the article's current price, with Lune's fee (the same as for subscriptions) worked out now.
create function public.create_article_order(buyer uuid, article uuid, ref text) returns table (amount numeric) language plpgsql as $$
declare
  a public.articles;
  percent numeric;
  fee numeric;
begin
  select * into a from public.articles where id = article and published_at is not null and removed_at is null;
  if a.id is null then
    raise exception 'This article doesn’t exist or was taken down.' using errcode = 'no_data_found';
  end if;
  if a.price_usdc is null then
    raise exception 'This article is free to read.' using errcode = 'check_violation';
  end if;
  if a.user_id = buyer then
    raise exception 'This is your own article.' using errcode = 'check_violation';
  end if;
  if public.bought_article(article, buyer) then
    raise exception 'You already bought this article.' using errcode = 'check_violation';
  end if;
  if public.is_blocked_between(buyer, a.user_id) or public.is_suspended(a.user_id) then
    raise exception 'You can’t buy this article.' using errcode = 'insufficient_privilege';
  end if;
  select r.fee_percent into percent from public.subscription_rules() r;
  fee := round(a.price_usdc * percent / 100, 2);
  insert into public.article_orders (reference, article_id, buyer_id, writer_id, amount_usdc, fee_percent, fee_usdc, writer_usdc)
  values (ref, a.id, buyer, a.user_id, a.price_usdc, percent, fee, a.price_usdc - fee);
  return query select a.price_usdc;
end;
$$;

-- What a creator is owed now includes the articles they sold, so the same payout screen covers both.
create or replace function public.creator_earnings(creator uuid) returns table (earned numeric, fee numeric, paid_out numeric, owed numeric, subscribers int) language sql stable as $$
  with e as (
         select coalesce(sum(x.mine), 0) as earned, coalesce(sum(x.fee), 0) as fee from (
           select creator_usdc as mine, fee_usdc as fee from public.subscription_orders where creator_id = creator and status = 'paid'
           union all
           select writer_usdc, fee_usdc from public.article_orders where writer_id = creator and status = 'paid') x),
       p as (select coalesce(sum(amount_usdc), 0) as paid from public.creator_payouts where creator_id = creator),
       s as (select count(*)::int as n from public.subscriptions where creator_id = creator and expires_at > now())
  select e.earned, e.fee, p.paid, e.earned - p.paid, s.n from e, p, s;
$$;

commit;
