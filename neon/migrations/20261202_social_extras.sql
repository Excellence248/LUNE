-- Social extras: reactions on posts, view counts, scheduled posts, chat presence and typing, editing and
-- starring messages, per-chat pin/mute/archive, and 24-hour stories.
-- Additive: nothing that exists is removed or changed in a way older code would notice. The app keeps
-- working before this runs (each feature says it isn't available yet). Run after 20261130_reply_pictures_video.sql.

begin;

-- ---------------------------------------------------------------- reactions on posts
-- A like can be one of six reactions. Every existing like stays a plain like, and counting likes still
-- counts every reaction, so older code reads the same numbers.
alter table public.likes add column kind text not null default 'like'
  check (kind in ('like', 'love', 'haha', 'wow', 'sad', 'angry'));

-- ---------------------------------------------------------------- view counts
-- Kept apart from posts so counting a view never touches the post row (or its edit guard).
create table public.post_views (
  post_id uuid primary key references public.posts(id) on delete cascade,
  views bigint not null default 0 check (views >= 0)
);

-- The same post as before, plus each like's reaction and the view count.
create or replace function public.post_json(po public.posts) returns jsonb language sql stable as $$
  select to_jsonb(po) || jsonb_build_object(
    'profiles', (select public.author_json(a) from public.profiles a where a.id = po.user_id),
    'likes', coalesce((select jsonb_agg(jsonb_build_object('user_id', l.user_id, 'kind', l.kind)) from public.likes l where l.post_id = po.id), '[]'::jsonb),
    'reposts', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id)) from public.reposts r where r.post_id = po.id), '[]'::jsonb),
    'replies', coalesce((select jsonb_agg(public.reply_json(rp) order by rp.created_at, rp.id) from public.replies rp where rp.post_id = po.id), '[]'::jsonb),
    'images', case
      when cardinality(po.image_urls) > 0 then to_jsonb(po.image_urls)
      when coalesce(po.image_url, '') <> '' then jsonb_build_array(po.image_url)
      else '[]'::jsonb end,
    'thread_count', (select count(*)::int from public.posts t where t.thread_root_id = po.id),
    'community', (select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name) from public.communities c where c.id = po.community_id),
    'quote', (
      select jsonb_build_object(
        'id', q.id, 'user_id', q.user_id, 'content', left(q.content, 600), 'created_at', q.created_at,
        'images', case when cardinality(q.image_urls) > 0 then to_jsonb(q.image_urls) when coalesce(q.image_url, '') <> '' then jsonb_build_array(q.image_url) else '[]'::jsonb end,
        'profiles', (select public.author_json(a) from public.profiles a where a.id = q.user_id))
      from public.posts q where q.id = po.quote_of),
    'quote_count', (select count(*)::int from public.posts qp where qp.quote_of = po.id),
    'poll', (
      select jsonb_build_object(
        'options', to_jsonb(pl.options), 'closes_at', pl.closes_at,
        'votes', coalesce((select jsonb_agg(jsonb_build_object('user_id', v.user_id, 'option', v.option)) from public.poll_votes v where v.post_id = pl.post_id), '[]'::jsonb))
      from public.polls pl where pl.post_id = po.id),
    'views', coalesce((select pv.views from public.post_views pv where pv.post_id = po.id), 0)
  );
$$;

-- ---------------------------------------------------------------- scheduled posts
-- What the member wrote, kept here until it is due; the server then publishes it through the normal
-- posting path (same checks, same notifications) and deletes this row.
create table public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 40000),
  publish_at timestamptz not null,
  created_at timestamptz not null default now(),
  failed_reason text
);
create index scheduled_posts_due on public.scheduled_posts (publish_at) where failed_reason is null;
create index scheduled_posts_user on public.scheduled_posts (user_id, publish_at);

-- ---------------------------------------------------------------- presence and typing
-- One row per member: when they last had Lune open, and who they are typing to (until typing_until).
-- hide_last_seen: others see neither their "online" nor their "last seen".
create table public.presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  typing_to uuid references public.profiles(id) on delete cascade,
  typing_until timestamptz,
  hide_last_seen boolean not null default false
);

-- ---------------------------------------------------------------- editing and starring messages
alter table public.direct_messages add column edited_at timestamptz;
-- Sent with Forward: the app labels it "Forwarded", like WhatsApp.
alter table public.direct_messages add column forwarded boolean not null default false;

create table public.message_stars (
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.direct_messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
create index message_stars_recent on public.message_stars (user_id, created_at desc);

-- ---------------------------------------------------------------- pin, mute and archive a chat
-- Each member's own settings for their chat with peer_id; the other member never sees them.
create table public.chat_settings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  peer_id uuid not null references public.profiles(id) on delete cascade,
  pinned_at timestamptz,
  muted_until timestamptz,
  archived_at timestamptz,
  primary key (user_id, peer_id),
  check (user_id <> peer_id)
);

-- ---------------------------------------------------------------- stories
-- A picture (an upload in public.media) or a line of text on a coloured background, visible for 24 hours
-- to the people who follow its author.
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  media_url text check (media_url is null or media_url ~ '^/api/media/[0-9a-f-]{36}$'),
  content text not null default '' check (char_length(content) <= 700),
  background text not null default 'violet' check (background in ('violet', 'midnight', 'rose', 'teal', 'amber', 'slate')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  check (media_url is not null or btrim(content) <> '')
);
create index stories_active on public.stories (user_id, expires_at);

create table public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

commit;
