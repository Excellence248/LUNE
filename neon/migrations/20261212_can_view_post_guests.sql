begin;

-- A guest (no viewer) must never count as allowed to read a subscribers-only post. Before this, a missing viewer made
-- the comparison null and the function fell back to "true". Every current caller passes a signed-in member, so nothing
-- was exposed, but the function should be right on its own.
create or replace function public.can_view_post(post uuid, viewer uuid) returns boolean language sql stable as $$
  select coalesce((
    select not p.subscribers_only
        or coalesce(p.user_id = viewer, false)
        or (viewer is not null and public.is_subscribed(viewer, p.user_id))
    from public.posts p where p.id = post), true);
$$;

commit;
