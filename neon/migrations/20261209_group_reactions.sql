begin;

-- Emoji reactions in group chats: one per member per message (picking another replaces it), like in one-to-one chats.
create table public.group_message_reactions (
  message_id uuid not null references public.group_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index group_message_reactions_message on public.group_message_reactions (message_id);

-- Only members of the group can react, and not to a message that was deleted or is a system note.
create function public.guard_group_reaction() returns trigger language plpgsql as $$
declare
  m public.group_messages;
begin
  select * into m from public.group_messages where id = new.message_id;
  if not exists (select 1 from public.group_members where group_id = m.group_id and user_id = new.user_id) then
    raise exception 'You are not part of this group.' using errcode = 'insufficient_privilege';
  end if;
  if m.deleted_at is not null or m.kind = 'system' then
    raise exception 'You can’t react to that message.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger group_message_reactions_guard before insert or update on public.group_message_reactions
  for each row execute function public.guard_group_reaction();

commit;
