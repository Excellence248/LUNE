-- Group chats. Additive. Run after 20261201_media_storage.sql (it needs nothing from it, only the earlier ones).
--
-- A group has 2 to 50 members. The creator is its admin; admins add and remove people and rename it, and
-- anyone can leave. You can only add people you follow or who follow you (nobody can be dropped into a group
-- by a stranger), never someone who has blocked you or whom you have blocked, and never a suspended account.
-- Messages are private to the members; pictures are tied to their group like picture messages are.

begin;

create table public.group_chats (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> '' and char_length(name) <= 50),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.group_chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  -- Everything after this moment, from other people, counts as unread.
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user on public.group_members (user_id);

create table public.group_images (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.group_chats(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
  bytes bytea not null check (octet_length(bytes) between 1 and 4194304),
  created_at timestamptz not null default now()
);
create index group_images_group on public.group_images (group_id);

create table public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.group_chats(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'image', 'system')),
  content text not null default '' check (char_length(content) <= 2000),
  image_id uuid references public.group_images(id) on delete cascade,
  reply_to_id uuid references public.group_messages(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default clock_timestamp(), -- real time, so messages in one transaction still sort in send order
  check (
    (kind = 'text' and image_id is null and btrim(content) <> '')
    or (kind = 'image' and image_id is not null)
    or (kind = 'system' and image_id is null and btrim(content) <> '')
  )
);
create index group_messages_thread on public.group_messages (group_id, created_at, id);

-- ---------------------------------------------------------------- guards
-- Backstop for API bugs: only members write to a group, and a suspended member cannot send.
create function public.group_messages_guard() returns trigger language plpgsql as $$
begin
  if new.kind <> 'system' then
    if not exists (select 1 from public.group_members where group_id = new.group_id and user_id = new.sender_id) then
      raise exception 'You are not in this group.' using errcode = '42501';
    end if;
    if public.is_suspended(new.sender_id) then
      raise exception 'This account is suspended.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger group_messages_guard before insert on public.group_messages for each row execute function public.group_messages_guard();

-- When someone leaves (or their account is deleted): an empty group disappears, and a group never ends up
-- without an admin (the member who has been there longest takes over).
create function public.group_members_after_delete() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.group_members where group_id = old.group_id) then
    delete from public.group_chats where id = old.group_id;
  elsif old.role = 'admin' and not exists (select 1 from public.group_members where group_id = old.group_id and role = 'admin') then
    update public.group_members set role = 'admin'
    where (group_id, user_id) = (select m.group_id, m.user_id from public.group_members m where m.group_id = old.group_id order by m.joined_at, m.user_id limit 1);
  end if;
  return null;
end;
$$;
create trigger group_members_after_delete after delete on public.group_members for each row execute function public.group_members_after_delete();

-- ---------------------------------------------------------------- helpers
create function public.display_name_of(p uuid) returns text language sql stable as $$
  select coalesce(nullif(btrim(display_name), ''), username) from public.profiles where id = p;
$$;

-- Everyone in `ids` must exist, not be suspended, not be blocked either way with `actor`, and follow or be
-- followed by `actor`.
create function public.assert_can_add_to_group(actor uuid, ids uuid[]) returns void language plpgsql as $$
declare
  x uuid;
  uname text;
begin
  foreach x in array ids loop
    select username into uname from public.profiles where id = x;
    if uname is null then
      raise exception 'Someone you picked no longer exists.' using errcode = 'check_violation';
    end if;
    if public.is_suspended(x) or public.is_blocked_between(actor, x) then
      raise exception 'You can’t add @% to a group.', uname using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.follows where (follower_id = actor and following_id = x) or (follower_id = x and following_id = actor)) then
      raise exception 'You can only add people you follow or who follow you (@% isn’t one of them).', uname using errcode = 'check_violation';
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------- actions (each is one transaction)
create function public.create_group(creator uuid, group_name text, member_ids uuid[]) returns uuid language plpgsql as $$
declare
  gid uuid;
  nm text := btrim(coalesce(group_name, ''));
  others uuid[];
begin
  if nm = '' or char_length(nm) > 50 then
    raise exception 'Give the group a name of up to 50 characters.' using errcode = 'check_violation';
  end if;
  select coalesce(array_agg(distinct x), '{}') into others from unnest(coalesce(member_ids, '{}')) x where x <> creator;
  if cardinality(others) < 1 then
    raise exception 'Add at least one other person.' using errcode = 'check_violation';
  end if;
  if cardinality(others) > 49 then
    raise exception 'A group can have up to 50 people.' using errcode = 'check_violation';
  end if;
  perform public.assert_can_add_to_group(creator, others);
  insert into public.group_chats (name, created_by) values (nm, creator) returning id into gid;
  insert into public.group_members (group_id, user_id, role) values (gid, creator, 'admin');
  insert into public.group_members (group_id, user_id) select gid, x from unnest(others) x;
  insert into public.group_messages (group_id, sender_id, kind, content)
  values (gid, creator, 'system', public.display_name_of(creator) || ' created the group');
  return gid;
end;
$$;

create function public.add_group_members(actor uuid, gid uuid, member_ids uuid[]) returns int language plpgsql as $$
declare
  fresh uuid[];
  names text;
begin
  if not exists (select 1 from public.group_members where group_id = gid and user_id = actor and role = 'admin') then
    raise exception 'Only a group admin can add people.' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct x), '{}') into fresh from unnest(coalesce(member_ids, '{}')) x
  where x <> actor and not exists (select 1 from public.group_members where group_id = gid and user_id = x);
  if cardinality(fresh) = 0 then return 0; end if;
  if (select count(*) from public.group_members where group_id = gid) + cardinality(fresh) > 50 then
    raise exception 'A group can have up to 50 people.' using errcode = 'check_violation';
  end if;
  perform public.assert_can_add_to_group(actor, fresh);
  insert into public.group_members (group_id, user_id) select gid, x from unnest(fresh) x;
  select string_agg(public.display_name_of(x), ', ') into names from unnest(fresh) x;
  insert into public.group_messages (group_id, sender_id, kind, content)
  values (gid, actor, 'system', public.display_name_of(actor) || ' added ' || names);
  update public.group_chats set last_message_at = clock_timestamp() where id = gid;
  return cardinality(fresh);
end;
$$;

-- Leaving (actor = target) or, for an admin, removing someone.
create function public.remove_group_member(actor uuid, gid uuid, target uuid) returns void language plpgsql as $$
declare
  target_name text := public.display_name_of(target);
  actor_name text := public.display_name_of(actor);
begin
  if not exists (select 1 from public.group_members where group_id = gid and user_id = actor) then
    raise exception 'You are not in this group.' using errcode = '42501';
  end if;
  if actor <> target and not exists (select 1 from public.group_members where group_id = gid and user_id = actor and role = 'admin') then
    raise exception 'Only a group admin can remove people.' using errcode = '42501';
  end if;
  delete from public.group_members where group_id = gid and user_id = target;
  if not found then
    raise exception 'That person isn’t in this group.' using errcode = 'P0002';
  end if;
  -- The trigger removed an empty group; otherwise leave a note.
  if exists (select 1 from public.group_chats where id = gid) then
    insert into public.group_messages (group_id, sender_id, kind, content)
    values (gid, actor, 'system', case when actor = target then actor_name || ' left' else actor_name || ' removed ' || target_name end);
    update public.group_chats set last_message_at = clock_timestamp() where id = gid;
  end if;
end;
$$;

create function public.rename_group(actor uuid, gid uuid, new_name text) returns void language plpgsql as $$
declare
  nm text := btrim(coalesce(new_name, ''));
begin
  if not exists (select 1 from public.group_members where group_id = gid and user_id = actor and role = 'admin') then
    raise exception 'Only a group admin can rename it.' using errcode = '42501';
  end if;
  if nm = '' or char_length(nm) > 50 then
    raise exception 'Give the group a name of up to 50 characters.' using errcode = 'check_violation';
  end if;
  update public.group_chats set name = nm, last_message_at = clock_timestamp() where id = gid;
  insert into public.group_messages (group_id, sender_id, kind, content)
  values (gid, actor, 'system', public.display_name_of(actor) || ' renamed the group to “' || nm || '”');
end;
$$;

commit;
