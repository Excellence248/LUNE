begin;

-- Appeals: a member can contest something an admin did to them (a removed post, reply, story or message, or a
-- suspension) within 30 days, once per action. An admin then upholds the decision or overturns it. Overturning
-- puts a removed post or reply back, or lifts a suspension; a removed story or message is only marked as withdrawn
-- (a story has expired and a blanked message cannot be restored).
create table public.appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  action_id uuid not null unique references public.admin_actions(id),
  message text not null check (char_length(btrim(message)) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'overturned', 'upheld')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  outcome text,
  created_at timestamptz not null default now()
);
create index appeals_open on public.appeals (created_at) where status = 'open';
create index appeals_user on public.appeals (user_id, created_at desc);

-- The audit log records what became of an appeal.
alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('suspend', 'reinstate', 'remove_post', 'remove_reply', 'grant_badge', 'revoke_badge', 'remove_community', 'remove_story', 'remove_message', 'appeal_overturned', 'appeal_upheld'));

-- Sends an appeal. Only about something done to you, only for these actions, only within 30 days, once.
create function public.file_appeal(member uuid, decision uuid, msg text) returns public.appeals language plpgsql as $$
declare
  a public.admin_actions;
  ap public.appeals;
begin
  select * into a from public.admin_actions where id = decision;
  if a.id is null or a.target_profile_id is distinct from member
     or a.action not in ('remove_post', 'remove_reply', 'remove_story', 'remove_message', 'suspend') then
    raise exception 'That decision was not found.' using errcode = 'no_data_found';
  end if;
  if a.created_at < now() - interval '30 days' then
    raise exception 'Appeals must be sent within 30 days of the decision.' using errcode = 'check_violation';
  end if;
  insert into public.appeals (user_id, action_id, message) values (member, decision, btrim(msg)) returning * into ap;
  return ap;
end;
$$;

-- An admin's decision. Needs the same permission as the original action.
create function public.decide_appeal(admin uuid, appeal uuid, overturn boolean, note text) returns public.appeals language plpgsql as $$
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
