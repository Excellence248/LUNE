begin;

-- Voice notes in group chats. The audio is stored per group (up to 3 MB and 2 minutes, like one-to-one voice
-- notes), so only people currently in that group can play it. A voice message is a group_messages row with
-- kind = 'voice' and no text.
create table public.group_voice_notes (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.group_chats(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content_type text not null check (content_type in ('audio/webm', 'audio/ogg', 'audio/mp4')),
  bytes bytea not null check (octet_length(bytes) between 1 and 3145728),
  duration_ms int not null check (duration_ms between 500 and 120000),
  peaks jsonb not null default '[]'::jsonb check (jsonb_typeof(peaks) = 'array' and jsonb_array_length(peaks) <= 64),
  created_at timestamptz not null default now()
);
create index group_voice_notes_group on public.group_voice_notes (group_id);

alter table public.group_messages add column voice_id uuid references public.group_voice_notes(id) on delete cascade;

-- Replace the checks that list the allowed kinds (whatever the database named them).
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.group_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%'
  loop
    execute format('alter table public.group_messages drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.group_messages add constraint group_messages_kind_check check (kind in ('text', 'image', 'voice', 'system'));
alter table public.group_messages add constraint group_messages_body_check check (
  (kind = 'text' and image_id is null and voice_id is null and btrim(content) <> '')
  or (kind = 'image' and image_id is not null and voice_id is null)
  or (kind = 'voice' and voice_id is not null and image_id is null and content = '')
  or (kind = 'system' and image_id is null and voice_id is null and btrim(content) <> '')
);

commit;
