-- Reports for stories and chat messages (one-to-one and group), and admin removal of them. Additive.
-- Run after 20261202_social_extras.sql (stories) and 20261202_group_chats.sql (groups).
--
-- A story expires after a day and a sender can delete a message, so a report keeps a copy of what was reported:
-- otherwise the evidence could be gone before an admin looks. Admins only ever see the one reported message,
-- never the rest of the conversation.

begin;

do $$
begin
  if to_regclass('public.stories') is null or to_regclass('public.group_chats') is null then
    raise exception 'Apply 20261202_social_extras.sql and 20261202_group_chats.sql first.';
  end if;
end;
$$;

-- ---------------------------------------------------------------- what can be reported
alter table public.reports drop constraint reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('post', 'reply', 'profile', 'story', 'message', 'group_message'));

-- A copy of the reported text, whether it came with a picture, and (stories) the picture's address.
alter table public.reports
  add column snapshot text not null default '' check (char_length(snapshot) <= 2000),
  add column snapshot_picture boolean not null default false,
  add column snapshot_media text check (snapshot_media is null or snapshot_media ~ '^/api/media/[0-9a-f-]{36}$');

-- ---------------------------------------------------------------- the audit log knows the new removals
alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('suspend', 'reinstate', 'remove_post', 'remove_reply', 'grant_badge', 'revoke_badge', 'remove_community', 'remove_story', 'remove_message'));

-- ---------------------------------------------------------------- removal by an admin
-- Each one copies what was removed into the audit log and closes the open reports about it.
create function public.admin_remove_story(admin uuid, story uuid, why text) returns void language plpgsql as $$
declare
  s public.stories;
begin
  perform public.require_permission(admin, 'content.remove_any');
  delete from public.stories where id = story returning * into s;
  if s.id is null then
    raise exception 'Story not found' using errcode = 'no_data_found';
  end if;
  insert into public.admin_actions (admin_id, action, target_profile_id, target_id, reason, details)
  values (admin, 'remove_story', s.user_id, s.id, why,
    jsonb_build_object('content', s.content, 'media_url', s.media_url, 'created_at', s.created_at));
  update public.reports set status = 'resolved', resolved_by = admin, resolved_at = now()
  where target_type = 'story' and target_id = s.id and status = 'open';
end;
$$;

-- A message is not deleted outright: it is blanked for everyone ("This message was deleted"), like when its sender deletes it.
create function public.admin_remove_chat_message(admin uuid, msg_kind text, msg uuid, why text) returns void language plpgsql as $$
declare
  who uuid;
  body text;
  had_picture boolean;
begin
  perform public.require_permission(admin, 'content.remove_any');
  if msg_kind = 'message' then
    update public.direct_messages set deleted_at = now() where id = msg and deleted_at is null
    returning sender_id, content, (image_id is not null) into who, body, had_picture;
  elsif msg_kind = 'group_message' then
    update public.group_messages set deleted_at = now() where id = msg and deleted_at is null and group_messages.kind <> 'system'
    returning sender_id, content, (image_id is not null) into who, body, had_picture;
  else
    raise exception 'Unknown kind of message' using errcode = 'check_violation';
  end if;
  if who is null then
    raise exception 'Message not found or already deleted' using errcode = 'no_data_found';
  end if;
  insert into public.admin_actions (admin_id, action, target_profile_id, target_id, reason, details)
  values (admin, 'remove_message', who, msg, why, jsonb_build_object('kind', msg_kind, 'content', body, 'picture', had_picture));
  update public.reports set status = 'resolved', resolved_by = admin, resolved_at = now()
  where target_type = msg_kind and target_id = msg and status = 'open';
end;
$$;

commit;
