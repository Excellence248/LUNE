-- The profile bell: a follower can ring the bell on someone's profile to be told when they post, add to their
-- story or go live. Additive. The app keeps working before this runs (the bell just isn't shown).
--
-- Only people who follow someone can ring their bell, and unfollowing (or a block) switches it off. The bell is
-- the follower's own choice and can be set to any mix of posts, stories and live rooms.

begin;

create table public.profile_bells (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  posts boolean not null default true,
  stories boolean not null default true,
  live boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (follower_id, target_id),
  check (follower_id <> target_id),
  -- A bell with everything off is just no bell: the row is deleted instead.
  check (posts or stories or live)
);
create index profile_bells_target on public.profile_bells (target_id);

-- Unfollowing rings the bell off.
create function public.profile_bells_on_unfollow() returns trigger language plpgsql as $$
begin
  delete from public.profile_bells where follower_id = old.follower_id and target_id = old.following_id;
  return null;
end;
$$;
create trigger profile_bells_on_unfollow after delete on public.follows
  for each row execute function public.profile_bells_on_unfollow();

-- Sets (or switches off) your bell for one person. All three off removes it.
create function public.set_profile_bell(follower uuid, target uuid, want_posts boolean, want_stories boolean, want_live boolean) returns void language plpgsql as $$
begin
  if follower = target then
    raise exception 'You can’t ring your own bell.' using errcode = 'check_violation';
  end if;
  if not (want_posts or want_stories or want_live) then
    delete from public.profile_bells where follower_id = follower and target_id = target;
    return;
  end if;
  if not exists (select 1 from public.follows where follower_id = follower and following_id = target) then
    raise exception 'Follow them first, then you can ring their bell.' using errcode = 'check_violation';
  end if;
  if public.is_blocked_between(follower, target) then
    raise exception 'You can’t do that with this account.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profile_bells where follower_id = follower and target_id = target)
     and (select count(*) from public.profile_bells where follower_id = follower) >= 200 then
    raise exception 'You can ring up to 200 bells. Switch one off first.' using errcode = 'check_violation';
  end if;
  insert into public.profile_bells (follower_id, target_id, posts, stories, live) values (follower, target, want_posts, want_stories, want_live)
  on conflict (follower_id, target_id) do update set posts = excluded.posts, stories = excluded.stories, live = excluded.live;
end;
$$;

-- ---------------------------------------------------------------- bell notifications in the Activity list
-- A post (links to it), a story or a live room (link to where to watch). `link` is an address inside the app.
alter table public.notifications add column link text check (link is null or link ~ '^/[A-Za-z0-9/_?=&.%-]{0,200}$');
alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('like', 'repost', 'reply', 'follow', 'bell_post', 'bell_story', 'bell_live'));
-- Follows, stories and live rooms have no post; likes, reposts, replies and bell posts always do.
alter table public.notifications drop constraint notifications_check1;
alter table public.notifications add constraint notifications_check1
  check ((type in ('follow', 'bell_story', 'bell_live')) = (post_id is null));

-- ---------------------------------------------------------------- push preferences
alter table public.notification_prefs add column bells boolean not null default true;

commit;
