begin;

-- Everyone also follows bosedetemilade075 (existing members now, new members on sign-up), like the founders.
create or replace function public.follow_founders(member uuid) returns void language plpgsql as $$
declare
  previous text := current_setting('lune.importing', true);
begin
  -- These follows should not ring anyone's notifications or trip the suspended-account check.
  perform set_config('lune.importing', 'on', true);
  insert into public.follows (follower_id, following_id)
  select member, f.id
  from public.profiles f
  where lower(f.username) in ('excel', 'sammyswago', 'bosedetemilade075')
    and f.id <> member
    and not public.is_blocked_between(member, f.id)
  on conflict do nothing;
  perform set_config('lune.importing', coalesce(previous, ''), true);
end;
$$;

-- A lasting gold verification tick for them (no expiry).
insert into public.user_badges (user_id, tier, expires_at)
select id, 'gold', null from public.profiles where lower(username) = 'bosedetemilade075'
on conflict (user_id) do update set tier = 'gold', expires_at = null;

-- Everyone already here.
select public.follow_founders(p.id) from public.profiles p;

commit;
