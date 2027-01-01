-- Spaces: live chat and reactions, removing someone from a space, and planned spaces with reminders. Additive.
-- Without it the app keeps working; those features just aren't shown.

begin;

-- Chat lines and reactions travel the same way as host controls, and are forgotten after 2 minutes like them.
alter table public.space_signals drop constraint space_signals_event_check;
alter table public.space_signals add constraint space_signals_event_check check (event in ('signal', 'control', 'chat', 'reaction'));

-- People a host or co-host removed. They can't come back to that space.
create table public.space_bans (
  space_id text not null check (space_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  member_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (space_id, member_id)
);

-- Spaces planned for later. The same id becomes the live space when its host starts it.
create table public.spaces_scheduled (
  space_id text primary key check (space_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  topic text check (topic is null or char_length(topic) <= 30),
  starts_at timestamptz not null,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create index spaces_scheduled_next on public.spaces_scheduled (starts_at) where started_at is null;
create index spaces_scheduled_host on public.spaces_scheduled (host_id);

create table public.space_reminders (
  space_id text not null references public.spaces_scheduled(space_id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (space_id, member_id)
);

commit;
