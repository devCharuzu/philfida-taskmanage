-- Run in an isolated migrated test database. All fixtures roll back.
begin;
insert into public."Users"("ID","Name","Email","Role","Password","Region") values
 ('android-e','Fixture','android-e@example.invalid','Employee','fixture','Region I'),
 ('android-f','Second','android-f@example.invalid','Employee','fixture','Region I'),
 ('android-d','Director','android-d@example.invalid','Director','fixture','Region I');
insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
 values ('android-t','android-e','Fixture','Test','Test','Region I');
set local role anon;
do $$
declare token text := public.taskflow_login('android-e','fixture','Region I')->>'token';
begin
  assert public.taskflow_session(token,'profile')->>'ID' = 'android-e';
  begin
    perform public.taskflow_claim();
    raise exception 'Anonymous worker call allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare
  first_login jsonb := public.taskflow_login('android-e','fixture','Region I');
  second_login jsonb := public.taskflow_login('android-f','fixture','Region I');
  director text := public.taskflow_login('android-d','fixture','Region I')->>'token';
  secret text := first_login->>'token';
  other text := second_login->>'token';
  payload jsonb := jsonb_build_object('installation',gen_random_uuid(),'tasks',true,'chats',true,'token',repeat('x',30));
  item record;
  event_id uuid;
begin
  assert secret is not null and other is not null;
  assert public.taskflow_login('android-e','','Region I')->>'error' = 'invalid_credentials';
  assert public.taskflow_login('android-e','fixture','Region V')->>'error' = 'invalid_region';
  assert not (public.taskflow_session(secret,'profile') ? 'Password');
  assert not has_function_privilege('anon','public.taskflow_claim()','execute');
  assert not has_table_privilege('authenticated','taskflow_private.devices','select');
  assert not has_table_privilege('anon','public.android_releases','select');
  perform public.taskflow_session(secret,'status','{"status":"Available"}');
  perform public.taskflow_session(secret,'save-schedule','{"schedule":{"ID":"android-leave","StartDate":"2027-01-01","EndDate":"2027-01-02","Type":"leave"}}');
  assert public.taskflow_session(secret,'schedules') @> '[{"ID":"android-leave","UserID":"android-e"}]'::jsonb;
  perform public.taskflow_session(secret,'cancel-schedule','{"scheduleId":"android-leave"}');
  perform public.taskflow_session(secret,'register',payload);
  perform public.taskflow_session(secret,'register',payload);
  perform public.taskflow_session(director,'notify','{"UserID":"android-e","Type":"task","Message":"Private content","TaskID":"android-t"}');
  begin
    perform public.taskflow_session(other,'notify','{"UserID":"android-e","Type":"chat","Message":"Wrong account","TaskID":"android-t"}');
    raise exception 'Unrelated account allowed to send';
  exception when insufficient_privilege then null; end;
  select * into strict item from public.taskflow_claim();
  event_id := item.event;
  assert not exists(select from public.taskflow_claim());
  assert public.taskflow_delivery(event_id,1,'check')->>'kind' = 'task';
  assert public.taskflow_session(secret,'resolve',jsonb_build_object('event',event_id))->>'taskId' = 'android-t';
  assert public.taskflow_session(other,'resolve',jsonb_build_object('event',event_id)) is null;
  perform public.taskflow_delivery(event_id,1,'retry');
  update taskflow_private.alerts set due=now() where event=event_id;
  select * into strict item from public.taskflow_claim();
  assert item.attempt = 2;
  perform public.taskflow_session(other,'register',payload);
  assert public.taskflow_delivery(event_id,2,'check') is null;
  perform public.taskflow_session(secret,'register',payload);
  perform public.taskflow_session(director,'notify','{"UserID":"android-e","Type":"chat","Message":"Chat","TaskID":"android-t"}');
  select * into strict item from public.taskflow_claim();
  assert public.taskflow_delivery(item.event,1,'check')->>'kind' = 'chat';
  perform public.taskflow_delivery(item.event,1,'invalid',payload->>'token');
  assert not exists(select from taskflow_private.devices where token=payload->>'token');
  perform public.taskflow_session(other,'register',payload);
  update public."Tasks" set "Region"='Region V' where "TaskID"='android-t';
  assert public.taskflow_session(secret,'resolve',jsonb_build_object('event',event_id)) is null;
  perform public.taskflow_revoke((first_login->>'revoke')::uuid);
  assert exists(select from taskflow_private.devices where token=payload->>'token');
  begin
    perform public.taskflow_session(secret,'touch');
    raise exception 'Revoked session accepted';
  exception when sqlstate '28000' then null; end;
  update public."Users" set "AccountStatus"='Deactivated' where "ID"='android-f';
  assert not exists(select from taskflow_private.devices where token=payload->>'token');
  update taskflow_private.sessions set expires = now() where staff = 'android-d';
  begin
    perform public.taskflow_session(director,'profile');
    raise exception 'Expired session accepted';
  exception when sqlstate '28000' then null; end;
end $$;
rollback;
