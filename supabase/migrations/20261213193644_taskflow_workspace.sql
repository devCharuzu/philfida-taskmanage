-- One workspace per Supabase project. This is an upgrade of the existing
-- TaskFlow tables, never a seed or a replacement of Auth, Storage or other apps.
-- Preserve the site's pre-existing policy definitions. Restrictive guards apply
-- even when an older permissive policy would have allowed a broader operation.
do $$ begin
  if to_regprocedure('taskflow_private.pilot_actor()') is not null then
    raise exception 'Use the separate staging migration history';
  end if;
  if not exists (select from storage.buckets where id='taskflow-files' and not public)
    then raise exception 'Expected private TaskFlow storage'; end if;
end $$;

-- Upgrade a legacy password only after the existing verifier succeeds.
-- Lock before verification so simultaneous logins cannot race a password
-- change. Google-only and pending accounts are untouched. An identical value
-- assignment is reserved for this migration and hashes even short legacy
-- passwords without weakening the policy for future password changes.
create function taskflow_private.hash_legacy_password()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  new."Password":=extensions.crypt(old."Password",extensions.gen_salt('bf',10));
  return new;
end $$;
revoke all on function taskflow_private.hash_legacy_password from public,anon,authenticated;
create trigger taskflow_upgrade_password before update of "Password" on public."Users"
  for each row when (new."Password"=old."Password" and nullif(btrim(old."Password"),'') is not null
    and old."Password" not like '$2a$%' and octet_length(old."Password")<=72)
  execute function taskflow_private.hash_legacy_password();

create function taskflow_private.sign_in(p_id text,p_password text,p_region text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u public."Users";
begin
  if p_id is not null then
    select * into u from public."Users" where "ID"=btrim(p_id) for update;
    if found and u."AccountStatus"='Active' and (p_region is null or p_region=u."Region")
      and u."Password" not like '$2a$%' and octet_length(u."Password")<=72
      and taskflow_private.password_matches(u."Password",p_password) then
      update public."Users" set "Password"="Password" where "ID"=u."ID";
    end if;
  end if;
  return taskflow_private.login(p_id,p_password,p_region);
end $$;
revoke all on function taskflow_private.sign_in,taskflow_private.login from public,anon,authenticated;
grant execute on function taskflow_private.sign_in to anon,authenticated;
create or replace function public.taskflow_login(p_id text,p_password text,p_region text)
returns jsonb language sql security invoker set search_path='' as $$
  select taskflow_private.sign_in(p_id,p_password,p_region)
$$;

create function taskflow_private.request_matches(s taskflow_private.sessions)
returns boolean language sql stable security invoker set search_path='' as $$
  select case when s.google_session is null then auth.uid() is null
    else s.google_session::text=auth.jwt()->>'session_id' and exists(
      select from public."Users" u where u."ID"=s.staff
        and lower(btrim(u."Email"))=taskflow_private.google_email()) end
$$;
revoke all on function taskflow_private.request_matches from public,anon,authenticated;

create or replace function taskflow_private.staff_actor()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',u."ID",'region',u."Region",'role',u."Role",
    'unit',coalesce(nullif(u."Unit",''),nullif(u."Office",'')))
  from taskflow_private.sessions s join public."Users" u on u."ID"=s.staff
  where s.digest = sha256(convert_to(
    nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8'))
    and taskflow_private.request_matches(s) and taskflow_private.valid_session(s)
$$;

revoke all on function taskflow_private.staff_actor() from public, anon, authenticated;
grant execute on function taskflow_private.staff_actor() to anon, authenticated;

-- All writes except scoped dispatch, work progress, messages, history and
-- inbox state run through session-checked operations. Keep older identity
-- arguments usable only by the internal functions that verify the caller.
revoke execute on function public._taskflow_verify_director_actor, public.director_set_account_status,
  public.director_update_user_role, public.director_delete_user, public.user_update_own_profile,
  public.user_update_status, public.unsend_comment, public.create_announcement, public.set_announcement_state,
  public.archive_announcement, public.user_get_presence_schedules, public.user_save_presence_schedule,
  public.user_cancel_presence_schedule from public,anon,authenticated;
revoke all on public."Users",public."Tasks",public."Comments",public."Notifications",
  public."TaskHistory",public."Announcements",public."AnnouncementRecipients",public."PresenceSchedules"
  from public,anon,authenticated;
grant select ("ID","Name","Email","Role","Unit","Office","Designation","ProfilePic","Status",
  "AccountStatus","CreatedAt","UpdatedAt","Region") on public."Users" to anon,authenticated;
grant select, insert("TaskID","EmployeeID","EmployeeName","Title","Instructions","FileLink","Status",
  "Archived","Deadline","Priority","Category","PriorityFlags","PurposeCheckboxes","ApprovalAction","Region","CreatedAt"),
  update("Status","ReceivedAt","CompletedAt") on public."Tasks" to anon,authenticated;
grant select,insert("TaskID","SenderName","SenderID","Message","TimeStamp","HiddenBy"),update("HiddenBy")
  on public."Comments" to anon,authenticated;
grant select,insert("TaskID","ActorID","Actor","Action","Note","CreatedAt") on public."TaskHistory" to anon,authenticated;
grant select,update("IsRead"),delete on public."Notifications" to anon,authenticated;
grant select on public."Announcements",public."AnnouncementRecipients" to anon,authenticated;
grant usage on sequence public."Comments_ID_seq",public."TaskHistory_ID_seq" to anon,authenticated;

-- Limit even old column-level grants. No unauthenticated roster lookups.
create policy staff_roster on public."Users" as restrictive for select to anon,authenticated
  using ("Region"=(select taskflow_private.staff_actor()->>'region'));
create policy staff_roster_read on public."Users" for select to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null);
create table taskflow_private.calendar_items (
  staff text references public."Users"("ID") on delete cascade,
  id text not null,
  item jsonb not null,
  primary key (staff, id),
  check (item->>'type' = 'normal' and item->>'id' = id)
);
alter table taskflow_private.calendar_items enable row level security;
revoke all on taskflow_private.calendar_items from public, anon, authenticated;

-- Sender access to receipts must not recurse through the recipient RLS policy.
create function taskflow_private.sent_notice(notice bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select from public."Announcements" a where a."ID"=notice
    and a."SenderID" = taskflow_private.staff_actor()->>'id'
    and a."Region" = taskflow_private.staff_actor()->>'region')
$$;
revoke all on function taskflow_private.sent_notice(bigint) from public, anon, authenticated;
grant execute on function taskflow_private.sent_notice(bigint) to anon,authenticated;
create policy staff_receipts on public."AnnouncementRecipients" as restrictive for select to anon,authenticated using (
  "UserID"=(select taskflow_private.staff_actor()->>'id') or taskflow_private.sent_notice("AnnouncementID"));
create policy staff_notice on public."Announcements" as restrictive for select to anon,authenticated using (
  "Region"=(select taskflow_private.staff_actor()->>'region') and (
    "SenderID"=(select taskflow_private.staff_actor()->>'id') or
    ("Archived"='FALSE' and ("ExpiresAt" is null or "ExpiresAt">now()) and exists (
      select from public."AnnouncementRecipients" r where r."AnnouncementID"="Announcements"."ID"
        and r."UserID"=(select taskflow_private.staff_actor()->>'id')))));

create policy staff_read_assignments on public."Tasks" as restrictive for select to anon,authenticated using (
  "Region"=(select taskflow_private.staff_actor()->>'region') and (
    "EmployeeID"=(select taskflow_private.staff_actor()->>'id')
    or (select taskflow_private.staff_actor()->>'role') in ('Director','Records')
    or ((select taskflow_private.staff_actor()->>'role')='Unit Head' and exists (
      select from public."Users" u where u."ID"="EmployeeID" and
        (select taskflow_private.staff_actor()->>'unit') in (u."Unit",u."Office")))));
create policy staff_assign on public."Tasks" as restrictive for insert to anon,authenticated with check (
  "Region"=(select taskflow_private.staff_actor()->>'region') and "Archived"='FALSE'
  and exists (select from public."Users" u where u."ID"="EmployeeID" and u."AccountStatus"='Active'
    and ((select taskflow_private.staff_actor()->>'role') in ('Director','Records')
      or ((select taskflow_private.staff_actor()->>'role')='Unit Head'
        and (select taskflow_private.staff_actor()->>'unit') in (u."Unit",u."Office")))));

create policy staff_status on public."Tasks" as restrictive for update to anon,authenticated
  using ("EmployeeID"=(select taskflow_private.staff_actor()->>'id'))
  with check ("EmployeeID"=(select taskflow_private.staff_actor()->>'id'));

-- Subqueries inherit the task table's region and recipient checks.
create policy staff_chat on public."Comments" as restrictive for select to anon,authenticated
  using (exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"));
create policy staff_post on public."Comments" as restrictive for insert to anon,authenticated with check (
  "SenderID"=(select taskflow_private.staff_actor()->>'id')
  and exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"));
create policy staff_read on public."Comments" as restrictive for update to anon,authenticated
  using (exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"))
  with check (exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"));
create policy staff_history on public."TaskHistory" as restrictive for select to anon,authenticated
  using (exists(select from public."Tasks" t where t."TaskID"="TaskHistory"."TaskID"));
create policy staff_log on public."TaskHistory" as restrictive for insert to anon,authenticated with check (
  "ActorID"=(select taskflow_private.staff_actor()->>'id')
  and exists(select from public."Tasks" t where t."TaskID"="TaskHistory"."TaskID"));
create policy staff_inbox on public."Notifications" as restrictive for all to anon,authenticated
  using ("UserID"=(select taskflow_private.staff_actor()->>'id'))
  with check ("UserID"=(select taskflow_private.staff_actor()->>'id'));
-- Serialize writes by owner across devices and reject intersecting time windows.
create function taskflow_private.check_calendar_window()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new."UserID", 0));
  if new."EndDate"+new."EndTime" <= new."StartDate"+new."StartTime" then
    raise exception 'Return must be after the start time.';
  end if;
  if exists (select from public."PresenceSchedules" p where p."UserID"=new."UserID" and p."ID"<>new."ID"
      and p."StartDate"+p."StartTime" < new."EndDate"+new."EndTime"
      and new."StartDate"+new."StartTime" < p."EndDate"+p."EndTime") then
    raise exception 'This time overlaps another travel or leave schedule.';
  end if;
  return new;
end $$;
revoke all on function taskflow_private.check_calendar_window() from public,anon,authenticated;
create trigger staff_schedule_window before insert or update of "StartDate","StartTime","EndDate","EndTime","UserID" on public."PresenceSchedules"
  for each row execute function taskflow_private.check_calendar_window();


-- Provide a permissive path for each granted operation, including tables
-- where the old site granted only anon access. The restrictive policies
-- above always apply. Unlisted operations are also denied by grants.
create policy workspace_tasks on public."Tasks" for all to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null) with check ((select taskflow_private.staff_actor()) is not null);
create policy workspace_chat on public."Comments" for all to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null) with check ((select taskflow_private.staff_actor()) is not null);
create policy workspace_history on public."TaskHistory" for all to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null) with check ((select taskflow_private.staff_actor()) is not null);
create policy workspace_inbox on public."Notifications" for all to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null) with check ((select taskflow_private.staff_actor()) is not null);
create policy workspace_notices on public."Announcements" for select to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null);
create policy workspace_receipts on public."AnnouncementRecipients" for select to anon,authenticated
  using ((select taskflow_private.staff_actor()) is not null);

-- Immutable names for new objects. Legacy uploads are readable only when
-- referenced by a visible record. Don't allow references to another user's
-- files to grant access via new dispatches, edits, or JSON chat payloads.
create function taskflow_private.owned_files(paths text, staff_id text)
returns boolean language sql immutable set search_path='' as $$
  select not exists(select from unnest(string_to_array(paths,'|')) path
    where path !~ '^staff/[A-Za-z0-9_-]+/[a-f0-9-]{36}/[A-Za-z0-9_.-]+$'
      or split_part(path,'/',2) is distinct from staff_id)
$$;
revoke all on function taskflow_private.owned_files from public,anon,authenticated;
grant execute on function taskflow_private.owned_files to anon,authenticated;
create policy staff_task_files on public."Tasks" as restrictive for insert to anon,authenticated
  with check (taskflow_private.owned_files("FileLink",(select taskflow_private.staff_actor()->>'id')));
create policy staff_chat_files on public."Comments" as restrictive for insert to anon,authenticated
  with check (taskflow_private.owned_files(case when pg_input_is_valid("Message",'jsonb')
    then "Message"::jsonb->>'files' end,"SenderID"));

-- A typed path in a reminder cannot grant a new reader access. Existing
-- unscoped schedules keep their original owner and exact attachment path.
create table taskflow_private.legacy_schedule_files as
  select distinct "UserID" as staff, unnest(string_to_array("Attachments",'|')) as path
  from public."PresenceSchedules" where nullif("Attachments",'') is not null;
alter table taskflow_private.legacy_schedule_files enable row level security;
revoke all on taskflow_private.legacy_schedule_files from public,anon,authenticated;
create function taskflow_private.calendar_file(path text)
returns boolean language sql stable security definer set search_path='' as $$
  with actor as (select taskflow_private.staff_actor() a)
  select exists (select from public."PresenceSchedules" p join public."Users" u on u."ID"=p."UserID",actor
    where p."Region"=a->>'region' and u."Region"=p."Region" and u."AccountStatus"='Active'
      and (p."UserID"=a->>'id' or p."Type"='travel')
      and ((path like 'staff/%' and p."UserID"=split_part(path,'/',2))
        or exists (select from taskflow_private.legacy_schedule_files f
          where f.staff=p."UserID" and f.path=$1))
      and path=any(string_to_array(p."Attachments",'|')))
$$;
create function taskflow_private.file_visible(object_name text)
returns boolean language sql stable security invoker set search_path='' as $$
  select case
    when taskflow_private.staff_actor() is null then false
    when object_name like 'staff/%' and split_part(object_name,'/',2)=taskflow_private.staff_actor()->>'id' then true
    else exists(select from public."Tasks" t where object_name=any(string_to_array(t."FileLink",'|')))
      or exists(select from public."Comments" c where object_name=any(string_to_array(
        case when pg_input_is_valid(c."Message",'jsonb') then c."Message"::jsonb->>'files' end,'|')))
      or exists(select from public."Announcements" a where object_name=any(string_to_array(a."FileLink",'|')))
      or taskflow_private.calendar_file(object_name)
  end
$$;
revoke all on function taskflow_private.file_visible,taskflow_private.calendar_file from public,anon,authenticated;
grant execute on function taskflow_private.file_visible,taskflow_private.calendar_file to anon,authenticated;
create policy staff_file_read on storage.objects as restrictive for select to anon,authenticated
  using (bucket_id <> 'taskflow-files' or taskflow_private.file_visible(name));
create policy staff_upload on storage.objects as restrictive for insert to anon,authenticated
  with check (bucket_id <> 'taskflow-files' or (name <> '' and name not like '%|%' and
    taskflow_private.owned_files(name,(select taskflow_private.staff_actor()->>'id'))));
create policy staff_no_overwrite on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id <> 'taskflow-files') with check (bucket_id <> 'taskflow-files');
create policy staff_no_delete on storage.objects as restrictive for delete to anon,authenticated
  using (bucket_id <> 'taskflow-files');

create or replace function public.mark_chat_read(p_task_id text, p_session_name text)
returns void language sql security invoker set search_path = '' as $$
  with reader as (
    select "ID", btrim("Name") as name from public."Users"
    where "ID" = (select taskflow_private.staff_actor()->>'id')
  )
  update public."Comments" c
     set "HiddenBy" = concat_ws(',',nullif(c."HiddenBy",''),r.name)
    from reader r
   where c."TaskID"=p_task_id and r.name <> ''
     and case when c."SenderID" is not null then c."SenderID"<>r."ID"
              else c."SenderName" is distinct from r.name end
     and not exists (
       select from unnest(string_to_array(coalesce(c."HiddenBy",''),',')) as seen(name)
       where btrim(seen.name)=r.name
     )
$$;
grant execute on function public.mark_chat_read(text,text) to anon,authenticated;
revoke execute on function taskflow_private.session_action from anon,authenticated;

create or replace function taskflow_private.workspace_action(p_token text, p_action text, p_input jsonb)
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
      where split_part(path,'/',2)<>staff_id or split_part(path,'/',1)<>'staff')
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
    if not taskflow_private.owned_files(payload->>'FileLink',staff_id) then raise exception 'Invalid attachment.'; end if;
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


revoke all on function taskflow_private.workspace_action from public,anon,authenticated;
grant execute on function taskflow_private.workspace_action to anon,authenticated;
create or replace function public.taskflow_session(p_token text,p_action text,p_input jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  -- The release server can validate a Google staff token without replaying
  -- a user's OAuth credentials. Browser calls always require both credentials.
  if current_user='service_role' and p_action='profile' then
    return taskflow_private.session_action(p_token,p_action,p_input);
  end if;
  return taskflow_private.workspace_action(p_token,p_action,p_input);
end $$;
notify pgrst,'reload schema';
