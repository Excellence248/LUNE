-- Pictures in replies and short video posts. Additive. Run after 20261126_reply_threads.sql.

begin;

-- ---------------------------------------------------------------- uploads may be short videos
-- Videos share the same upload store as pictures (same 4 MB request limit, so short clips only).
alter table public.media drop constraint if exists media_content_type_check;
alter table public.media add constraint media_content_type_check check (content_type in (
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'));

-- ---------------------------------------------------------------- one picture per reply
alter table public.replies add column image_url text check (image_url is null or image_url ~ '^/api/media/[0-9a-f-]{36}$');
-- A reply may now be just a picture.
alter table public.replies drop constraint if exists replies_content_check;
alter table public.replies add constraint replies_content_check check (
  char_length(content) <= 1000 and (btrim(content) <> '' or image_url is not null));

-- ---------------------------------------------------------------- one video per post
alter table public.posts add column video_url text check (video_url is null or video_url ~ '^/api/media/[0-9a-f-]{36}$');
alter table public.posts drop constraint posts_not_empty;
alter table public.posts add constraint posts_not_empty check (
  btrim(content) <> '' or coalesce(image_url, '') <> '' or cardinality(image_urls) > 0 or video_url is not null or post_type is not distinct from 'repost'
);

-- A thread's first post may carry a video ({ content, images, video }); it is set in the same insert so a
-- video-only post passes posts_not_empty.
create or replace function public.create_post_thread(author uuid, community uuid, parts jsonb) returns uuid language plpgsql as $$
declare
  root uuid;
  part jsonb;
  slot int := 0;
  pictures text[];
  new_id uuid;
begin
  if jsonb_typeof(parts) <> 'array' or jsonb_array_length(parts) not between 1 and 10 then
    raise exception 'A thread has 1 to 10 posts.' using errcode = 'check_violation';
  end if;
  for part in select value from jsonb_array_elements(parts) loop
    select coalesce(array_agg(picture), '{}') into pictures from jsonb_array_elements_text(coalesce(part -> 'images', '[]'::jsonb)) as picture;
    insert into public.posts (user_id, content, image_url, image_urls, video_url, community_id, thread_root_id, thread_position)
    values (author, btrim(coalesce(part ->> 'content', '')), pictures[1], pictures, case when slot = 0 then part ->> 'video' end, community, root, slot)
    returning id into new_id;
    if slot = 0 then root := new_id; end if;
    slot := slot + 1;
  end loop;
  return root;
end;
$$;

-- Uploads count as "in use" when a post, reply, profile or community points at them; the rest go after a day.
create or replace function public.delete_orphan_media() returns int language sql as $$
  with gone as (
    delete from public.media m
    where m.created_at < now() - interval '1 day'
      and not exists (select 1 from public.posts p where p.image_url = '/api/media/' || m.id or p.image_urls @> array['/api/media/' || m.id::text] or p.video_url = '/api/media/' || m.id)
      and not exists (select 1 from public.replies r where r.image_url = '/api/media/' || m.id)
      and not exists (select 1 from public.profiles pr where pr.avatar_url = '/api/media/' || m.id or pr.cover_url = '/api/media/' || m.id)
      and not exists (select 1 from public.communities c where c.avatar_url = '/api/media/' || m.id or c.cover_url = '/api/media/' || m.id)
    returning 1
  )
  select count(*)::int from gone;
$$;

commit;
