-- Phones running the Lune app (Flutter): their Firebase Cloud Messaging tokens, so notifications reach
-- the app while it is closed. Additive. Run after 20261202_social_extras.sql.

begin;

create table public.device_tokens (
  token text primary key check (char_length(token) between 32 and 4096),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null default 'android' check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index device_tokens_user on public.device_tokens (user_id);

commit;
