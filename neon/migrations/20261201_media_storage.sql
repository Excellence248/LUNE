-- Uploads can live in Vercel Blob (CDN storage) instead of inside the database. Additive; run after
-- 20261130_reply_pictures_video.sql. Until a Blob store is connected nothing changes: uploads keep
-- going into the database, and the app works before and after this migration.

begin;

-- ---------------------------------------------------------------- where the bytes live
-- A row now has either its bytes (database) or a blob_url (Blob). The public path /api/media/<id> never changes.
alter table public.media add column blob_url text
  check (blob_url is null or blob_url ~ '^https://[a-zA-Z0-9-]+\.public\.blob\.vercel-storage\.com/.+');
alter table public.media alter column bytes drop not null;
alter table public.media add constraint media_has_content check (bytes is not null or blob_url is not null);
-- One upload can become only one media row.
create unique index media_blob_url_key on public.media (blob_url) where blob_url is not null;

-- ---------------------------------------------------------------- size is stored, not computed
-- It was computed from the bytes, which a blob row does not have. Per-member storage totals still use it.
alter table public.media drop column size;
alter table public.media add column size int;
update public.media set size = octet_length(bytes);
create function public.media_set_size() returns trigger language plpgsql as $$
begin
  if new.size is null and new.bytes is not null then new.size := octet_length(new.bytes); end if;
  return new;
end;
$$;
create trigger media_size before insert on public.media for each row execute function public.media_set_size();

-- ---------------------------------------------------------------- unused uploads
-- Uploads nobody points at after a day. The server deletes their blobs first, then these rows.
create function public.orphan_media() returns table (id uuid, blob_url text) language sql stable as $$
  select m.id, m.blob_url
  from public.media m
  where m.created_at < now() - interval '1 day'
    and not exists (select 1 from public.posts p where p.image_url = '/api/media/' || m.id or p.image_urls @> array['/api/media/' || m.id::text] or p.video_url = '/api/media/' || m.id)
    and not exists (select 1 from public.replies r where r.image_url = '/api/media/' || m.id)
    and not exists (select 1 from public.profiles pr where pr.avatar_url = '/api/media/' || m.id or pr.cover_url = '/api/media/' || m.id)
    and not exists (select 1 from public.communities c where c.avatar_url = '/api/media/' || m.id or c.cover_url = '/api/media/' || m.id);
$$;

create or replace function public.delete_orphan_media() returns int language sql as $$
  with gone as (delete from public.media where id in (select o.id from public.orphan_media() o) returning 1)
  select count(*)::int from gone;
$$;

commit;
