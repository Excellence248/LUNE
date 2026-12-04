begin;

-- Words a member doesn't want to see: posts containing them are hidden from that member's feeds and search.
create table public.muted_words (
  user_id uuid not null references public.profiles(id) on delete cascade,
  word text not null check (char_length(word) between 2 and 40 and word = btrim(word) and word = lower(word)),
  created_at timestamptz not null default now(),
  primary key (user_id, word)
);

-- At most 50 per member.
create function public.limit_muted_words() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.muted_words where user_id = new.user_id) >= 50 then
    raise exception 'You can mute up to 50 words.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger muted_words_limit before insert on public.muted_words
  for each row execute function public.limit_muted_words();

commit;
