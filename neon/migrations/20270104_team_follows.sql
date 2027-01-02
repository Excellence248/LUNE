begin;

-- Everyone follows the Lune team: Excel, SammySwago and bosedetemilade075.
-- 20261207 and 20261211 looked the three up by username as each member signed up. So members who joined before one of them
-- had that name never followed them, and a change of username would stop new follows (or hand them to whoever took the old
-- name). The team is now a list of accounts, whatever they are called. Members can still unfollow afterwards.

create table public.team_follows (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now()
);

create or replace function public.follow_founders(member uuid) returns void language plpgsql as $$
declare
  previous text := current_setting('lune.importing', true);
begin
  -- These follows should not ring anyone's notifications or trip the suspended-account check.
  perform set_config('lune.importing', 'on', true);
  insert into public.follows (follower_id, following_id)
  select member, t.profile_id
  from public.team_follows t
  where t.profile_id <> member
    and not public.is_blocked_between(member, t.profile_id)
  on conflict do nothing;
  perform set_config('lune.importing', coalesce(previous, ''), true);
end;
$$;

-- Adding an account to the team makes everyone already here follow it. To add one later:
--   insert into public.team_follows (profile_id) select id from public.profiles where lower(username) = 'their_username';
create function public.follow_new_team_member() returns trigger language plpgsql as $$
declare
  previous text := current_setting('lune.importing', true);
begin
  perform set_config('lune.importing', 'on', true);
  insert into public.follows (follower_id, following_id)
  select p.id, new.profile_id
  from public.profiles p
  where p.id <> new.profile_id
    and not public.is_blocked_between(p.id, new.profile_id)
  on conflict do nothing;
  perform set_config('lune.importing', coalesce(previous, ''), true);
  return null;
end;
$$;
create trigger team_follows_everyone after insert on public.team_follows
  for each row execute function public.follow_new_team_member();

-- By username, or for the two founders by the account IDs in role_bootstrap if they go by another name now.
insert into public.team_follows (profile_id)
select id from public.profiles where lower(username) in ('excel', 'sammyswago', 'bosedetemilade075')
union
select id from public.profiles where id = '2b4a3834-f524-4458-9066-500d638069de'
  and not exists (select 1 from public.profiles where lower(username) = 'excel')
union
select id from public.profiles where id = 'cfaa2613-87d9-4327-aee5-71720ca9e138'
  and not exists (select 1 from public.profiles where lower(username) = 'sammyswago');

-- Nobody else can take these names if the team moves on from them.
insert into public.reserved_names (normalized, owner_id, note)
select lower(username), id, 'Team' from public.profiles where lower(username) in ('excel', 'bosedetemilade075')
on conflict do nothing;

-- Follower and following numbers left suspended accounts in, while the lists they open leave them out. Now they agree.
create or replace view public.profile_stats as
select
  p.id as profile_id,
  (select count(*) from public.follows f where f.following_id = p.id and not exists (
    select 1 from public.profile_suspensions s where s.profile_id = f.follower_id and s.lifted_at is null and (s.expires_at is null or s.expires_at > now())))::int as followers,
  (select count(*) from public.follows f where f.follower_id = p.id and not exists (
    select 1 from public.profile_suspensions s where s.profile_id = f.following_id and s.lifted_at is null and (s.expires_at is null or s.expires_at > now())))::int as following,
  (select count(*) from public.posts po where po.user_id = p.id)::int as posts,
  (select count(*) from public.replies r where r.user_id = p.id)::int as replies,
  (select count(*) from public.reposts rp where rp.user_id = p.id)::int as reposts,
  (select count(*) from public.likes l where l.user_id = p.id)::int as likes_given,
  (select count(*) from public.likes l join public.posts po on po.id = l.post_id where po.user_id = p.id)::int as likes_received,
  (select count(*) from public.reposts rp join public.posts po on po.id = rp.post_id where po.user_id = p.id)::int as reposts_received
from public.profiles p;

commit;
