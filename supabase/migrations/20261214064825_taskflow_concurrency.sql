-- One scalar result avoids the REST row limit on each workspace collection.
-- All table queries run as the caller, with the same staff header and RLS as REST.
create function public.taskflow_snapshot(p_revision text default null)
returns json language plpgsql security invoker set search_path='' as $$
declare
  token text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session';
  actor jsonb := taskflow_private.staff_actor();
  schedules jsonb;
  snapshot json;
  revision text;
begin
  if actor is null then raise exception 'Sign in again.' using errcode='28000'; end if;
  schedules := public.taskflow_session(token,'schedules');
  select json_build_object(
    'tasks', coalesce((select json_agg(t order by t."CreatedAt",t."TaskID")
      from public."Tasks" t where t."Region"=actor->>'region'),'[]'),
    'users', coalesce((select json_agg(u order by u."ID") from (
      select "ID","Name","Email","Role","Unit","Office","Designation","ProfilePic",
        "Status","AccountStatus","CreatedAt","UpdatedAt","Region"
      from public."Users" where "Region"=actor->>'region') u),'[]'),
    'comments', coalesce((select json_agg(c order by c."ID") from public."Comments" c),'[]'),
    'notifications', coalesce((select json_agg(n order by n."ID" desc) from (
      select * from public."Notifications" where "UserID"=actor->>'id' order by "ID" desc limit 20) n),'[]'),
    'history', coalesce((select json_agg(h order by h."CreatedAt",h."ID") from public."TaskHistory" h),'[]'),
    'availabilitySchedules', schedules
  ) into snapshot;
  revision := encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
  if revision=p_revision then return json_build_object('revision',revision); end if;
  return json_build_object('revision',revision,'data',snapshot);
end $$;
revoke all on function public.taskflow_snapshot(text) from public,anon,authenticated;
grant execute on function public.taskflow_snapshot(text) to anon,authenticated;

-- Store only fingerprints. Existing logout/expiry cleanup removes these as well.
create table taskflow_private.submissions (
  session_digest bytea references taskflow_private.sessions(digest) on delete cascade,
  request_id uuid,
  fingerprint bytea not null,
  primary key(session_digest,request_id)
);
alter table taskflow_private.submissions enable row level security;
revoke all on taskflow_private.submissions from public,anon,authenticated;
grant select,insert on taskflow_private.submissions to anon,authenticated;
create policy own_submissions on taskflow_private.submissions for all to anon,authenticated
  using (session_digest=sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8'))
    and (select taskflow_private.staff_actor()) is not null)
  with check (session_digest=sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8'))
    and (select taskflow_private.staff_actor()) is not null);

create function public.taskflow_submit(p_action text,p_input jsonb,p_request uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  token text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session';
  actor jsonb := taskflow_private.staff_actor();
  staff text := actor->>'id';
  person text;
  signature bytea;
  assignment public."Tasks";
  state text := p_input->>'status';
  kind text := 'task';
  message text;
  target text;
  dispatcher text;
  sender_name text;
  note jsonb;
  alerts jsonb := '[]';
begin
  if staff is null then raise exception 'Sign in again.' using errcode='28000'; end if;
  -- Lock this session before writing. The existing notification and schedule
  -- functions lock it too, so take locks in consistent order across devices.
  person := public.taskflow_session(token,'profile')->>'Name';
  if p_action in ('dispatch','chat','announce','feedback') then
    signature := sha256(convert_to(jsonb_build_array(p_action,p_input)::text,'UTF8'));
    insert into taskflow_private.submissions(session_digest,request_id,fingerprint)
      values(sha256(convert_to(token,'UTF8')),p_request,signature) on conflict do nothing;
    if not found then
      if not exists(select from taskflow_private.submissions where request_id=p_request and fingerprint=signature)
        then raise exception 'This request has already been used.'; end if;
      return jsonb_build_object('replayed',true);
    end if;
  end if;

  if p_action='announce' then
    perform public.taskflow_session(token,'announce',p_input);
  elsif p_action='feedback' then
    perform public.taskflow_feedback(token,'send',p_input);
  elsif p_action='dispatch' then
    if jsonb_array_length(p_input)=0 or jsonb_array_length(p_input) is distinct from
        (select count(distinct item->>'EmployeeID') from jsonb_array_elements(p_input) item)
      then raise exception 'Choose distinct recipients.'; end if;
    -- Use the installed Tasks type (legacy checkbox columns can be text or JSON).
    for assignment in
      insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","FileLink",
        "Status","Archived","Deadline","Priority","Category","PriorityFlags","PurposeCheckboxes","ApprovalAction","Region","CreatedAt")
      select t."TaskID",t."EmployeeID",u."Name",t."Title",t."Instructions",t."FileLink",'Assigned','FALSE',
        t."Deadline",t."Priority",t."Category",t."PriorityFlags",t."PurposeCheckboxes",t."ApprovalAction",actor->>'region',now()
      from jsonb_populate_recordset(null::public."Tasks",p_input) t
      left join public."Users" u on u."ID"=t."EmployeeID"
      returning *
    loop
      insert into public."TaskHistory"("TaskID","Action","Actor","ActorID")
        values(assignment."TaskID",'Dispatched',person,staff);
      note := public.taskflow_session(token,'notify',jsonb_build_object('Type','task','TaskID',assignment."TaskID",
        'UserID',assignment."EmployeeID",'Message',format('📋 New task assigned to you: "%s"',assignment."Title")));
      alerts := alerts || (note->'ID');
    end loop;
  elsif p_action in ('status','chat') then
    if p_action='status' then
      -- PostgreSQL rechecks the old state after waiting on a concurrent writer.
      update public."Tasks" set "Status"=state,
        "ReceivedAt"=case when state='Received' then now() else "ReceivedAt" end,
        "CompletedAt"=case when state='Completed' then now() else "CompletedAt" end
      where "TaskID"=p_input->>'taskId' and "EmployeeID"=staff and "Archived"='FALSE'
        and "Status"=case state when 'Received' then 'Assigned' when 'Completed' then 'Received' end
      returning * into assignment;
      if not found then
        if exists(select from public."Tasks" where "TaskID"=p_input->>'taskId' and "EmployeeID"=staff
          and (("Status"=state and state in ('Received','Completed')) or ("Status"='Completed' and state='Received')))
          then return jsonb_build_object('replayed',true); end if;
        raise exception 'Task unavailable or changed. Refresh and try again.';
      end if;
      insert into public."TaskHistory"("TaskID","Action","Actor","ActorID")
        values(assignment."TaskID",state,person,staff);
      message := format('✅ %s %s "%s"',person,case state when 'Received' then 'accepted' else 'completed' end,assignment."Title");
    else
      select * into strict assignment from public."Tasks" where "TaskID"=p_input->>'taskId' and "Archived"='FALSE';
      insert into public."Comments"("TaskID","SenderName","SenderID","Message","HiddenBy")
        values(assignment."TaskID",person,staff,p_input->>'message','');
      kind := 'chat';
      message := format('💬 New message on "%s": %s',assignment."Title",left(p_input->>'preview',50));
    end if;
    if assignment."EmployeeID"=staff then
      select "ActorID","Actor" into dispatcher,sender_name from public."TaskHistory"
        where "TaskID"=assignment."TaskID" and "Action"='Dispatched' order by "CreatedAt","ID" limit 1;
      if dispatcher is null then
        select "ID" into dispatcher from public."Users" where "Name"=sender_name order by "ID" limit 1;
      end if;
    else
      dispatcher := assignment."EmployeeID";
    end if;
    for target in select "ID" from public."Users" where "ID"<>staff and "AccountStatus"='Active'
      and ("ID"=dispatcher or (dispatcher is null and kind='task' and "Role"='Director'))
    loop
      begin
        note := public.taskflow_session(token,'notify',jsonb_build_object(
          'Type',kind,'TaskID',assignment."TaskID",'UserID',target,'Message',message));
        alerts := alerts || (note->'ID');
      exception when insufficient_privilege then
        -- Dispatchers may since have moved units and lost access to this task.
        null;
      end;
    end loop;
  else
    raise exception 'Unsupported operation.';
  end if;
  return jsonb_build_object('notifications',alerts);
end $$;
revoke all on function public.taskflow_submit(text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.taskflow_submit(text,jsonb,uuid) to anon,authenticated;
notify pgrst,'reload schema';
