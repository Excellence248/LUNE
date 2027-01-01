-- Articles: long-form writing, for members with a blue or gold tick. Additive.
-- Run after 20261213_appeals.sql.
--
-- Anyone can read a published article. Only a member with a tick that has not run out can write one, and the
-- database itself checks that (guard_article), so no route can forget to. When a tick runs out, what was already
-- published stays up; its writer can still take it down or delete it, but not change it or publish more.

begin;

do $$
begin
  if to_regclass('public.appeals') is null then
    raise exception 'Apply 20261213_appeals.sql first.';
  end if;
end;
$$;

-- ---------------------------------------------------------------- who may write
create function public.has_tick(member uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.user_badges b where b.user_id = member and b.tier in ('blue', 'gold') and (b.expires_at is null or b.expires_at > now()));
$$;

-- ---------------------------------------------------------------- articles
create table public.articles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 150),
  subtitle text not null default '' check (char_length(subtitle) <= 300),
  cover_url text check (cover_url is null or cover_url ~ '^/api/media/[0-9a-f-]{36}$'),
  body text not null default '' check (char_length(body) <= 60000), -- simple Markdown, shown without ever becoming HTML
  words int not null default 0 check (words >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz, -- null: a draft only its writer can see
  edited_at timestamptz,    -- changed after it was published
  removed_at timestamptz    -- taken down by an admin; an appeal can put it back
);
create index articles_published on public.articles (published_at desc, id desc) where published_at is not null and removed_at is null;
create index articles_user on public.articles (user_id, updated_at desc);

create table public.article_likes (
  article_id uuid not null references public.articles(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (article_id, user_id)
);
create index article_likes_user on public.article_likes (user_id);

create function public.guard_article() returns trigger language plpgsql as $$
declare
  rewritten boolean;
begin
  if tg_op = 'INSERT' then
    if not public.has_tick(new.user_id) then
      raise exception 'Articles are for members with a blue or gold tick.' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  rewritten := (new.title, new.subtitle, new.cover_url, new.body) is distinct from (old.title, old.subtitle, old.cover_url, old.body);
  if (rewritten or (new.published_at is not null and old.published_at is null)) and not public.has_tick(new.user_id) then
    raise exception 'Articles are for members with a blue or gold tick.' using errcode = 'insufficient_privilege';
  end if;
  if rewritten then
    new.updated_at := now();
    if old.published_at is not null and new.published_at is not null then new.edited_at := now(); end if;
  end if;
  return new;
end;
$$;
create trigger articles_guard before insert or update on public.articles for each row execute function public.guard_article();

-- ---------------------------------------------------------------- pictures in articles are in use
create or replace function public.orphan_media() returns table (id uuid, blob_url text) language sql stable as $$
  select m.id, m.blob_url
  from public.media m
  where m.created_at < now() - interval '1 day'
    and not exists (select 1 from public.posts p where p.image_url = '/api/media/' || m.id or p.image_urls @> array['/api/media/' || m.id::text] or p.video_url = '/api/media/' || m.id)
    and not exists (select 1 from public.replies r where r.image_url = '/api/media/' || m.id)
    and not exists (select 1 from public.profiles pr where pr.avatar_url = '/api/media/' || m.id or pr.cover_url = '/api/media/' || m.id)
    and not exists (select 1 from public.communities c where c.avatar_url = '/api/media/' || m.id or c.cover_url = '/api/media/' || m.id)
    and not exists (select 1 from public.articles a where a.user_id = m.owner_id and (a.cover_url = '/api/media/' || m.id or strpos(a.body, '/api/media/' || m.id) > 0));
$$;

-- ---------------------------------------------------------------- moderation
alter table public.moderation_events drop constraint if exists moderation_events_surface_check;
alter table public.moderation_events add constraint moderation_events_surface_check
  check (surface in ('post', 'reply', 'bio', 'username', 'display_name', 'message', 'community', 'article'));

alter table public.reports drop constraint reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('post', 'reply', 'profile', 'story', 'message', 'group_message', 'article'));

-- 'resolve_report' and 'dismiss_report' had fallen out of this list, so admins could not close a report.
alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('suspend', 'reinstate', 'remove_post', 'remove_reply', 'grant_badge', 'revoke_badge', 'remove_community', 'remove_story', 'remove_message', 'appeal_overturned', 'appeal_upheld', 'remove_article', 'resolve_report', 'dismiss_report'));

-- Takes an article down. It is hidden rather than deleted, so an appeal can put it back exactly as it was.
create function public.admin_remove_article(admin uuid, article uuid, why text) returns void language plpgsql as $$
declare
  a public.articles;
begin
  perform public.require_permission(admin, 'content.remove_any');
  update public.articles set removed_at = now() where id = article and published_at is not null and removed_at is null returning * into a;
  if a.id is null then
    raise exception 'Article not found' using errcode = 'no_data_found';
  end if;
  insert into public.admin_actions (admin_id, action, target_profile_id, target_id, reason, details)
  values (admin, 'remove_article', a.user_id, a.id, why,
    jsonb_build_object('content', a.title || E'\n\n' || left(a.body, 1500), 'created_at', a.created_at));
  update public.reports set status = 'resolved', resolved_by = admin, resolved_at = now()
  where target_type = 'article' and target_id = a.id and status = 'open';
end;
$$;

-- Appeals, as in 20261213, now also about an article.
create or replace function public.file_appeal(member uuid, decision uuid, msg text) returns public.appeals language plpgsql as $$
declare
  a public.admin_actions;
  ap public.appeals;
begin
  select * into a from public.admin_actions where id = decision;
  if a.id is null or a.target_profile_id is distinct from member
     or a.action not in ('remove_post', 'remove_reply', 'remove_story', 'remove_message', 'remove_article', 'suspend') then
    raise exception 'That decision was not found.' using errcode = 'no_data_found';
  end if;
  if a.created_at < now() - interval '30 days' then
    raise exception 'Appeals must be sent within 30 days of the decision.' using errcode = 'check_violation';
  end if;
  insert into public.appeals (user_id, action_id, message) values (member, decision, btrim(msg)) returning * into ap;
  return ap;
end;
$$;

create or replace function public.decide_appeal(admin uuid, appeal uuid, overturn boolean, note text) returns public.appeals language plpgsql as $$
declare
  ap public.appeals;
  a public.admin_actions;
  restored text := '';
begin
  select * into ap from public.appeals where id = appeal for update;
  if ap.id is null then
    raise exception 'Appeal not found' using errcode = 'no_data_found';
  end if;
  if ap.status <> 'open' then
    raise exception 'This appeal has already been decided.' using errcode = 'check_violation';
  end if;
  select * into a from public.admin_actions where id = ap.action_id;
  if a.action = 'suspend' then
    perform public.require_permission(admin, 'member.suspend');
  else
    perform public.require_permission(admin, 'content.remove_any');
  end if;

  if overturn then
    if a.action = 'remove_post' then
      begin
        insert into public.posts (user_id, content, image_url, created_at)
        values (a.target_profile_id, coalesce(a.details ->> 'content', ''), nullif(a.details ->> 'image_url', ''), (a.details ->> 'created_at')::timestamptz);
        restored := 'The post was put back.';
      exception when others then
        restored := 'The post could not be put back automatically.';
      end;
    elsif a.action = 'remove_reply' then
      begin
        insert into public.replies (post_id, user_id, content, created_at)
        values ((a.details ->> 'post_id')::uuid, a.target_profile_id, coalesce(a.details ->> 'content', ''), (a.details ->> 'created_at')::timestamptz);
        restored := 'The reply was put back.';
      exception when others then
        restored := 'The reply could not be put back automatically (its post may be gone).';
      end;
    elsif a.action = 'suspend' then
      begin
        perform public.admin_reinstate_member(admin, a.target_profile_id, 'Appeal overturned');
        restored := 'The suspension was lifted.';
      exception when no_data_found then
        restored := 'The suspension had already ended.';
      end;
    elsif a.action = 'remove_article' then
      update public.articles set removed_at = null where id = a.target_id and removed_at is not null;
      restored := case when found then 'The article was put back.' else 'The article could not be put back: its writer has deleted it.' end;
    else
      restored := 'The decision is withdrawn. A story or message can’t be put back.';
    end if;
  end if;

  update public.appeals set status = case when overturn then 'overturned' else 'upheld' end,
    decided_by = admin, decided_at = now(), decision_note = nullif(left(btrim(coalesce(note, '')), 500), ''), outcome = nullif(restored, '')
  where id = appeal returning * into ap;
  insert into public.admin_actions (admin_id, action, target_profile_id, target_id, reason, details)
  values (admin, case when overturn then 'appeal_overturned' else 'appeal_upheld' end, a.target_profile_id, ap.id,
    coalesce(nullif(btrim(note), ''), 'No note'), jsonb_build_object('action_id', a.id, 'outcome', restored));
  return ap;
end;
$$;

commit;
