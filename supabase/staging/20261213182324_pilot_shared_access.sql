-- Apply only to the isolated pilot after taskflow_enrollment. Keep the same regional and
-- per-assignment policies for both sign-in methods. Never grant raw Users writes.
do $$
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null
    or to_regprocedure('public.taskflow_register(text,text,text,text,text)') is null
    then raise exception 'Expected TaskFlow staging with shared enrollment'; end if;
end $$;

create function taskflow_private.request_matches(s taskflow_private.sessions)
returns boolean language sql stable security invoker set search_path='' as $$
  select case when s.google_session is null then auth.uid() is null
    else s.google_session::text=auth.jwt()->>'session_id' and exists(
      select from public."Users" u where u."ID"=s.staff
        and lower(btrim(u."Email"))=taskflow_private.google_email()) end
$$;
revoke all on function taskflow_private.request_matches from public,anon,authenticated;

create or replace function taskflow_private.pilot_actor()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',u."ID",'region',u."Region",'role',u."Role",
    'unit',coalesce(nullif(u."Unit",''),nullif(u."Office",'')))
  from taskflow_private.sessions s join public."Users" u on u."ID"=s.staff
  where s.digest = sha256(convert_to(
    nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8'))
    and taskflow_private.request_matches(s) and taskflow_private.valid_session(s)
$$;

alter policy pilot_roster on public."Users" to anon,authenticated;
alter policy pilot_read_assignments on public."Tasks" to anon,authenticated;
alter policy pilot_assign on public."Tasks" to anon,authenticated;
alter policy pilot_status on public."Tasks" to anon,authenticated;
alter policy pilot_chat on public."Comments" to anon,authenticated;
alter policy pilot_post on public."Comments" to anon,authenticated;
alter policy pilot_read on public."Comments" to anon,authenticated;
alter policy pilot_history on public."TaskHistory" to anon,authenticated;
alter policy pilot_log on public."TaskHistory" to anon,authenticated;
alter policy pilot_inbox on public."Notifications" to anon,authenticated;
alter policy pilot_notice on public."Announcements" to anon,authenticated;
alter policy pilot_receipts on public."AnnouncementRecipients" to anon,authenticated;
grant select ("ID","Name","Email","Role","Unit","Office","Designation","ProfilePic","Status",
  "AccountStatus","CreatedAt","UpdatedAt","Region","SignatoryName","SignatoryDesignation") on public."Users" to authenticated;
grant select,insert,update("Status","ReceivedAt","CompletedAt") on public."Tasks" to authenticated;
grant select,insert,update("HiddenBy") on public."Comments" to authenticated;
grant select,insert on public."TaskHistory" to authenticated;
grant select,update("IsRead"),delete on public."Notifications" to authenticated;
grant select on public."Announcements",public."AnnouncementRecipients" to authenticated;
grant usage on sequence public."Comments_ID_seq",public."TaskHistory_ID_seq" to authenticated;
grant execute on function taskflow_private.pilot_actor,taskflow_private.sent_notice,
  taskflow_private.pilot_travel_order,public.mark_chat_read,taskflow_private.pilot_action,
  public.taskflow_session,public.taskflow_pilot_phone_status,taskflow_private.pilot_phone_status to authenticated;
-- All client session actions must enter through the checked dispatcher.
revoke execute on function taskflow_private.session_action from anon,authenticated;

create or replace function taskflow_private.pilot_action(p_token text, p_action text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor jsonb;
  staff_id text;
  region_name text;
  subject text := p_input->>'userId';
  recipients text[];
  notice_id bigint;
  assignment public."Tasks";
  payload jsonb;
  ids text[];
  changed integer;
  answer jsonb;
begin
  if not exists(select from taskflow_private.sessions s
    where s.digest=sha256(convert_to(p_token,'UTF8')) and taskflow_private.request_matches(s)) then
    raise exception 'Sign in again.' using errcode='28000';
  end if;
  if p_action not in ('unsend','announce','notice-state','notice-archive','task-edit','task-archive','task-delete',
      'account-status','account-edit','account-delete','calendar-list','calendar-save','schedules') then
    return taskflow_private.session_action(p_token,p_action,p_input);
  end if;
  actor := taskflow_private.session_action(p_token,'profile','{}');
  staff_id := actor->>'ID';
  region_name := actor->>'Region';

  case
  when p_action='unsend' then
    -- Resolve the sender from this session even when two users have the
    -- same display name. Never grant clients the legacy ID-based RPC.
    update public."Comments" c set "Message"='', "Unsent"=true
      where c."ID"=(p_input->>'commentId')::bigint and c."SenderID"=staff_id
        and taskflow_private.can_open(staff_id,c."TaskID");
    if not found then raise exception 'Message unavailable.' using errcode='42501'; end if;
  when p_action='announce' then
    select array_agg(distinct value) into recipients from jsonb_array_elements_text(p_input->'recipientIds');
    if recipients is null or exists (
      select from unnest(recipients) id where not exists (
        select from public."Users" u where u."ID"=id and u."AccountStatus"='Active'
          and u."ID"<>staff_id and u."Region"=region_name)
    ) then raise exception 'Choose active recipients in your region.'; end if;
    if (p_input->>'expiresAt')::timestamptz <= now() then raise exception 'Choose a future expiry.'; end if;
    if exists (select from unnest(string_to_array(p_input->>'fileLink','|')) path
      where split_part(path,'/',2)<>staff_id or split_part(path,'/',1)<>'pilot')
      then raise exception 'Invalid attachment.'; end if;
    return to_jsonb(public.create_announcement(staff_id,p_input->>'title',p_input->>'body',
      p_input->>'fileLink',(p_input->>'expiresAt')::timestamptz,recipients));
  when p_action in ('notice-state','notice-archive') then
    notice_id := (p_input->>'id')::bigint;
    if not exists (select from public."Announcements" a where a."ID"=notice_id and a."Region"=region_name)
      then raise exception 'Announcement unavailable.'; end if;
    if p_action='notice-state' then
      if not exists (select from public."AnnouncementRecipients" r where r."AnnouncementID"=notice_id
                     and r."UserID"=staff_id) then raise exception 'Not a recipient.'; end if;
      perform public.set_announcement_state(notice_id,staff_id,(p_input->>'isRead')::boolean,
        (p_input->>'dismissed')::boolean,(p_input->>'archived')::boolean);
    else
      perform public.archive_announcement(notice_id,staff_id,(p_input->>'archived')::boolean);
    end if;
  when p_action in ('account-status','account-edit','account-delete') then
    if actor->>'Role'<>'Director' or subject=staff_id then raise exception 'Select another staff account.'; end if;
    if actor->>'authMethod'='manual' and not exists(select from public."Users" u where u."ID"=staff_id
      and taskflow_private.password_matches(u."Password",p_input->>'confirm'))
      then raise exception 'Incorrect director password.'; end if;
    perform 1 from public."Users" u where u."ID"=subject and u."Region"=region_name for update;
    if not found then raise exception 'Account unavailable.'; end if;
    if p_action='account-status' then
      if coalesce(p_input->>'status','') not in ('Active','Deactivated') then raise exception 'Invalid account status.'; end if;
      perform public.director_set_account_status(staff_id,p_input->>'confirm',subject,p_input->>'status');
      if p_input->>'status'='Active' then
        insert into public."Notifications"("UserID","Message","Type") values (subject,'Your account is active.','info');
      end if;
    elsif p_action='account-edit' then
      if nullif(trim(p_input->>'name'),'') is null or nullif(trim(p_input->>'unit'),'') is null
        then raise exception 'Enter a name and unit or office.'; end if;
      perform public.director_update_user_role(staff_id,p_input->>'confirm',subject,p_input->>'role',p_input->>'unit');
      update public."Users" set "Name"=trim(p_input->>'name'),"Designation"=trim(coalesce(p_input->>'designation','')),
        "Email"=nullif(lower(trim(p_input->>'email')),'') where "ID"=subject;
      update public."PresenceSchedules" set "EmployeeName"=trim(p_input->>'name') where "UserID"=subject;
      update public."Tasks" set "EmployeeName"=trim(p_input->>'name') where "EmployeeID"=subject;
    else
      perform public.director_delete_user(staff_id,p_input->>'confirm',subject);
    end if;
  when p_action='task-edit' then
    select * into assignment from public."Tasks" where "TaskID"=p_input->>'taskId' and "Region"=region_name for update;
    if not found or not (actor->>'Role' in ('Director','Records') or
      (actor->>'Role'='Unit Head' and taskflow_private.can_open(staff_id,assignment."TaskID") and
      (assignment."EmployeeID"=staff_id or exists (select from public."TaskHistory" h
       where h."TaskID"=assignment."TaskID" and h."ActorID"=staff_id and h."Action"='Dispatched'))))
      then raise exception 'Cannot edit this assignment.'; end if;
    payload := p_input->'updates';
    if nullif(trim(payload->>'Title'),'') is null then raise exception 'Task title required.'; end if;
    update public."Tasks" set "Title"=payload->>'Title',"Instructions"=coalesce(payload->>'Instructions',''),
      "Priority"=payload->>'Priority',"Category"=payload->>'Category',"Deadline"=(payload->>'Deadline')::timestamptz,
      "FileLink"=coalesce(payload->>'FileLink',"FileLink") where "TaskID"=assignment."TaskID";
  when p_action in ('task-archive','task-delete') then
    if actor->>'Role' not in ('Director','Records') then raise exception 'No archive access.'; end if;
    select array_agg(distinct value) into ids from jsonb_array_elements_text(p_input->'ids');
    if ids is null then raise exception 'Choose an assignment.'; end if;
    if p_action='task-archive' then
      update public."Tasks" set "Archived"=case when (p_input->>'archived')::boolean then 'TRUE' else 'FALSE' end
        where "TaskID"=any(ids) and "Region"=region_name;
    else
      delete from public."Notifications" where "TaskID" in (select "TaskID" from public."Tasks"
        where "TaskID"=any(ids) and "Region"=region_name and "Archived"='TRUE');
      delete from public."Tasks" where "TaskID"=any(ids) and "Region"=region_name and "Archived"='TRUE';
    end if;
    get diagnostics changed = row_count;
    if changed<>cardinality(ids) then raise exception 'Assignment unavailable. Refresh and try again.'; end if;
  when p_action='schedules' then
    select coalesce(jsonb_agg(p order by p."StartDate",p."StartTime",p."ID"),'[]') into answer
      from public."PresenceSchedules" p join public."Users" u on u."ID"=p."UserID"
      where u."Region"=region_name and p."Region"=region_name and u."AccountStatus"='Active';
    return answer;
  when p_action='calendar-list' then
    select coalesce(jsonb_agg(item order by id),'[]') into answer from taskflow_private.calendar_items
      where staff=staff_id;
    return answer;
  when p_action='calendar-save' then
    -- Deltas only. Saving a stale tab cannot replace other devices' lists.
    delete from taskflow_private.calendar_items where staff=staff_id and id in
      (select value from jsonb_array_elements_text(p_input->'remove'));
    for payload in select value from jsonb_array_elements(p_input->'cancel') loop
      if nullif(trim(payload#>>'{}'),'') is null then raise exception 'Missing schedule ID.'; end if;
      perform taskflow_private.session_action(p_token,'cancel-schedule',jsonb_build_object('scheduleId',payload));
    end loop;
    for payload in select value from jsonb_array_elements(p_input->'schedules') loop
      perform taskflow_private.session_action(p_token,'save-schedule',jsonb_build_object('schedule',payload));
    end loop;
    for payload in select value from jsonb_array_elements(p_input->'items') loop
      if payload->>'type' is distinct from 'normal' or nullif(trim(payload->>'title'),'') is null
        or (payload->>'date')::date is null or (payload->>'time')::time is null
        or length(payload::text)>65536 then raise exception 'Invalid calendar reminder.'; end if;
      insert into taskflow_private.calendar_items(staff,id,item) values (staff_id,payload->>'id',payload)
        on conflict(staff,id) do update set item=excluded.item;
    end loop;
  else raise exception 'Unsupported operation.';
  end case;
  return 'true'::jsonb;
end $$;

create or replace function taskflow_private.pilot_phone_status(p_token text, p_staff text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  director_region text;
  channels jsonb;
  recent jsonb;
begin
  select u."Region" into director_region
    from taskflow_private.sessions s join public."Users" u on u."ID" = s.staff
    where s.digest = sha256(convert_to(p_token, 'UTF8')) and taskflow_private.request_matches(s)
      and u."Role" = 'Director' and taskflow_private.valid_session(s);
  if director_region is null or not exists (
    select from public."Users" t where t."ID" = p_staff and t."Region" = director_region
      and t."AccountStatus" = 'Active'
  ) then raise exception 'Phone test unavailable' using errcode='42501'; end if;

  select jsonb_build_object('active', count(*), 'tasks', count(*) filter (where d.tasks),
    'chats', count(*) filter (where d.chats)) into channels
    from taskflow_private.devices d join taskflow_private.sessions s on s.id=d.session_id
    where s.staff=p_staff and taskflow_private.valid_session(s);

  -- A one-way reference lets the browser match a saved observation to one alert.
  -- Neither the route event nor an installation or notification ID leaves the server.
  select coalesce(jsonb_agg(jsonb_build_object(
    'ref', left(encode(sha256(uuid_send(a.event)), 'hex'), 24),
    'kind', a.kind, 'created', a.created, 'accepted', a.accepted,
    'attempts', a.attempts,
    'state', case when a.accepted is not null then 'accepted'
                  when a.due is null or a.created <= now()-interval '1 hour'
                    or (a.attempts >= 5 and a.due <= now()) then 'stopped'
                  else 'pending' end
  ) order by a.created desc, a.event), '[]'::jsonb) into recent from (
    select event, kind, created, accepted, due, attempts
      from taskflow_private.alerts where recipient=p_staff and created >= now()-interval '48 hours'
      order by created desc, event limit 80
  ) a;
  return jsonb_build_object('channels', channels, 'recent', recent);
end $$;

notify pgrst, 'reload schema';
