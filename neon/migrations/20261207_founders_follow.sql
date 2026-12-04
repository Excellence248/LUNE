begin;

-- Everyone follows the two founders, Excel and SammySwago: existing members now, new members on sign-up.
-- Members can still unfollow them afterwards; nothing here forces the follow back.

create function public.follow_founders(member uuid) returns void language plpgsql as $$
declare
  previous text := current_setting('lune.importing', true);
begin
  -- These follows should not ring the founders' notifications or trip the suspended-account check.
  perform set_config('lune.importing', 'on', true);
  insert into public.follows (follower_id, following_id)
  select member, f.id
  from public.profiles f
  where lower(f.username) in ('excel', 'sammyswago')
    and f.id <> member
    and not public.is_blocked_between(member, f.id)
  on conflict do nothing;
  perform set_config('lune.importing', coalesce(previous, ''), true);
end;
$$;

create function public.follow_founders_on_signup() returns trigger language plpgsql as $$
begin
  perform public.follow_founders(new.id);
  return null;
end;
$$;
create trigger profiles_follow_founders after insert on public.profiles
  for each row execute function public.follow_founders_on_signup();

-- Everyone already here.
select public.follow_founders(p.id) from public.profiles p;

commit;
