-- Staging only. Apply immediately after the TaskFlow baseline on an empty project.
-- This manual sign-in pilot deliberately excludes enrollment, admin RPCs and uploads.
do $$
begin
  if exists (select 1 from public."Users") or exists (select 1 from auth.users)
    or exists (select 1 from storage.objects) then
    raise exception 'The Android pilot requires an unused staging database';
  end if;
end $$;

-- Only the verified staff session can authorize the pilot's PostgREST requests.
-- The underlying session table stays private even to signed-in clients.
create function taskflow_private.pilot_actor()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',u."ID",'region',u."Region",'role',u."Role")
  from taskflow_private.sessions s join public."Users" u on u."ID"=s.staff
  where s.digest = sha256(convert_to(
    nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8'))
    and s.google_session is null and taskflow_private.valid_session(s)
$$;
revoke all on function taskflow_private.pilot_actor() from public,anon,authenticated;
grant execute on function taskflow_private.pilot_actor() to anon;

-- Replace the baseline's permissive policies only on these freshly created tables.
do $$
declare p record;
begin
  for p in select * from pg_policies where schemaname='public'
    and tablename in ('Users','Tasks','Comments','TaskHistory','Notifications','Announcements','AnnouncementRecipients')
  loop
    execute format('drop policy %I on public.%I',p.policyname,p.tablename);
  end loop;
end $$;
create policy "No attachments during pilot" on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id <> 'taskflow-files') with check (bucket_id <> 'taskflow-files');

-- Legacy functions accept caller-provided identities. Session RPCs can still use
-- the underlying routines internally. Claim and delivery remain service-only.
revoke execute on function public.update_updated_at_column,public._taskflow_verify_director_actor,
  public.director_set_account_status,public.director_update_user_role,public.director_delete_user,
  public.user_update_own_profile,public.user_update_status,public.unsend_comment,
  public.save_push_subscription,public.delete_push_subscription,public.login_user,
  public.create_announcement,public.set_announcement_state,public.archive_announcement,
  public.user_get_presence_schedules,public.user_save_presence_schedule,public.user_cancel_presence_schedule
  from public,anon,authenticated;
alter function public.update_updated_at_column() set search_path = '';
alter function public.mark_chat_read(text,text) security invoker;
revoke all on public."Users", public."Tasks", public."Comments", public."Notifications",
  public."TaskHistory", public."Announcements", public."AnnouncementRecipients", public."PushSubscriptions"
  from public,anon,authenticated;
grant select ("ID","Name","Email","Role","Unit","Office","Designation","ProfilePic","Status",
  "AccountStatus","CreatedAt","UpdatedAt","Region","SignatoryName","SignatoryDesignation") on public."Users" to anon;
grant select,insert,update("Status","ReceivedAt","CompletedAt") on public."Tasks" to anon;
grant select,insert,update("HiddenBy") on public."Comments" to anon;
grant select,insert on public."TaskHistory" to anon;
grant select,update("IsRead"),delete on public."Notifications" to anon;
grant select on public."Announcements",public."AnnouncementRecipients" to anon;
grant usage on sequence public."Comments_ID_seq",public."TaskHistory_ID_seq" to anon;

create policy pilot_roster on public."Users" for select to anon
  using ("Region" = (select taskflow_private.pilot_actor()->>'region'));
create policy pilot_tasks on public."Tasks" for select to anon using (
  "Region" = (select taskflow_private.pilot_actor()->>'region')
  and ("EmployeeID" = (select taskflow_private.pilot_actor()->>'id')
    or (select taskflow_private.pilot_actor()->>'role')='Director'));
create policy pilot_dispatch on public."Tasks" for insert to anon with check (
  (select taskflow_private.pilot_actor()->>'role')='Director'
  and "Region"=(select taskflow_private.pilot_actor()->>'region')
  and exists(select from public."Users" u where u."ID"="EmployeeID" and u."AccountStatus"='Active'));
create policy pilot_status on public."Tasks" for update to anon
  using ("EmployeeID"=(select taskflow_private.pilot_actor()->>'id'))
  with check ("EmployeeID"=(select taskflow_private.pilot_actor()->>'id'));

-- Subqueries inherit the task table's region and recipient checks.
create policy pilot_chat on public."Comments" for select to anon
  using (exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"));
create policy pilot_post on public."Comments" for insert to anon with check (
  "SenderID"=(select taskflow_private.pilot_actor()->>'id')
  and exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"));
create policy pilot_read on public."Comments" for update to anon
  using (exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"))
  with check (exists(select from public."Tasks" t where t."TaskID"="Comments"."TaskID"));
create policy pilot_history on public."TaskHistory" for select to anon
  using (exists(select from public."Tasks" t where t."TaskID"="TaskHistory"."TaskID"));
create policy pilot_log on public."TaskHistory" for insert to anon with check (
  "ActorID"=(select taskflow_private.pilot_actor()->>'id')
  and exists(select from public."Tasks" t where t."TaskID"="TaskHistory"."TaskID"));
create policy pilot_inbox on public."Notifications" for all to anon
  using ("UserID"=(select taskflow_private.pilot_actor()->>'id'))
  with check ("UserID"=(select taskflow_private.pilot_actor()->>'id'));
create policy pilot_recipients on public."AnnouncementRecipients" for select to anon
  using ("UserID"=(select taskflow_private.pilot_actor()->>'id'));
create policy pilot_announcements on public."Announcements" for select to anon
  using ("Region"=(select taskflow_private.pilot_actor()->>'region'));
notify pgrst, 'reload schema';
