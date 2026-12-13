-- Synthetic identities, no OAuth traffic, no committed accounts or alerts.
begin;
set local plpgsql.check_asserts=on;
do $$
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null then raise exception 'Expected staging'; end if;
end $$;
insert into public."Users"("ID","Name","Role","Password","Email","Region")
  values('enroll-director','Enrollment Director','Director','test-only','director@enroll.invalid','Region XIII');
create temporary table enrollment(receipt text,employee text,director text,google_token text);
grant select,insert,update on enrollment to anon,authenticated;
set local role anon;
do $$
declare
  response jsonb;
  manager text := public.taskflow_login('enroll-director','test-only','Region XIII')->>'token';
  employee_token text;
begin
  assert manager is not null;
  assert not has_table_privilege('anon','public."Users"','insert');
  assert not has_table_privilege('authenticated','public."Users"','insert');
  assert not has_column_privilege('authenticated','public."Users"','Password','select');
  assert not has_function_privilege('authenticated','taskflow_private.request_account(text,text,text,text,text)','execute');
  assert public.taskflow_login(null,null,'Region XIII')->>'error'='invalid_credentials';
  assert public.taskflow_register('bad/id','Rejected','','Region XIII','sample-pw')->>'error'='invalid_details';
  begin
    perform public.taskflow_register('short-pass','Rejected','','Region XIII','x');
    assert false;
  exception when invalid_parameter_value then null; end;
  response := public.taskflow_register('enroll-staff','Enrollment Employee',' Staff@enroll.invalid ','Region XIII','sample-pw');
  assert response->>'error'='pending' and response ? 'receipt' and not response ? 'token';
  assert not public.taskflow_approved(response->>'receipt');
  assert public.taskflow_register('other-staff','Rejected','STAFF@ENROLL.INVALID','Region XIII','sample-pw')->>'error'='exists';
  assert public.taskflow_register('enroll-staff','Rejected','','Region XIII','sample-pw')->>'error'='exists';
  assert public.taskflow_register('enroll-noemail','Optional email','','Region XIII','sample-pw')->>'error'='pending';
  assert public.taskflow_login('enroll-staff','sample-pw','Region XIII')->>'error'='pending';
  assert public.taskflow_login('enroll-staff','incorrect','Region XIII')->>'error'='invalid_credentials';
  assert not exists(select "ID" from public."Users");
  perform set_config('request.headers',jsonb_build_object('x-taskflow-session',manager)::text,true);
  assert (select count(*) from public."Notifications" where "UserID"='enroll-director' and "Message" like '%(ID: enroll-staff)')=1;
  assert exists(select "ID" from public."Users" where "ID"='enroll-staff' and "Role"='Employee' and "AccountStatus"='Pending');
  perform public.taskflow_session(manager,'account-status','{"userId":"enroll-staff","status":"Active","confirm":"test-only"}');
  assert public.taskflow_approved(response->>'receipt') and not public.taskflow_approved('enroll-staff');
  employee_token := public.taskflow_login('enroll-staff','sample-pw','Region XIII')->>'token';
  assert public.taskflow_session(employee_token,'profile')->>'ID'='enroll-staff';
  insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
    values ('enroll-task','enroll-staff','Enrollment Employee','One assignment','Fixture','Region XIII');
  insert into enrollment values (response->>'receipt',employee_token,manager,null);
end $$;
reset role;
do $$
declare
  stored text := (select "Password" from public."Users" where "ID"='enroll-staff');
begin
  assert stored like '$2a$%' and public.taskflow_login('enroll-staff',stored,'Region XIII')->>'error'='invalid_credentials';
  assert (select "ID" from public.login_user('enroll-staff','sample-pw','Region XIII'))='enroll-staff';
end $$;

-- Emulate the claims and provider records created by Supabase. Never use a real email here.
insert into auth.users(id,email,email_confirmed_at) values
  ('a432c8ae-e7a8-43f5-b349-25f217ca1241','staff@enroll.invalid',now()),
  ('a432c8ae-e7a8-43f5-b349-25f217ca1242','google@enroll.invalid',now()),
  ('a432c8ae-e7a8-43f5-b349-25f217ca1243','director@enroll.invalid',now());
insert into auth.identities(user_id,provider,provider_id,identity_data)
  select id,'google',id::text,jsonb_build_object('sub',id,'email',email,'email_verified',true,'full_name','Synthetic')
  from auth.users where id in ('a432c8ae-e7a8-43f5-b349-25f217ca1241','a432c8ae-e7a8-43f5-b349-25f217ca1242','a432c8ae-e7a8-43f5-b349-25f217ca1243');
insert into auth.sessions(id,user_id) values
  ('25e434d4-8324-48fe-b49f-bc1751187021','a432c8ae-e7a8-43f5-b349-25f217ca1241'),
  ('25e434d4-8324-48fe-b49f-bc1751187022','a432c8ae-e7a8-43f5-b349-25f217ca1242'),
  ('25e434d4-8324-48fe-b49f-bc1751187023','a432c8ae-e7a8-43f5-b349-25f217ca1243');
set local role authenticated;
do $$
declare
  claims jsonb := '{"role":"authenticated","sub":"a432c8ae-e7a8-43f5-b349-25f217ca1241","session_id":"25e434d4-8324-48fe-b49f-bc1751187021","email":"staff@enroll.invalid","app_metadata":{"provider":"google"},"amr":[{"method":"oauth"}]}';
  grant_data jsonb;
  request jsonb;
  director_token text;
begin
  perform set_config('request.jwt.claims',(claims-'amr')::text,true);
  assert public.taskflow_login(null,null,'Region XIII')->>'error'='invalid_credentials';
  perform set_config('request.jwt.claims',claims::text,true);
  assert not exists(select "ID" from public."Users");
  grant_data := public.taskflow_login(null,null,'Region I');
  assert grant_data ? 'token';
  assert public.taskflow_session(grant_data->>'token','profile') @> '{"ID":"enroll-staff","authMethod":"google","Region":"Region XIII"}'::jsonb;
  perform set_config('request.headers',jsonb_build_object('x-taskflow-session',grant_data->>'token')::text,true);
  assert exists(select from public."Tasks" where "TaskID"='enroll-task');
  assert public.taskflow_session(grant_data->>'token','calendar-list')='[]'::jsonb;
  update public."Tasks" set "Status"='Received' where "TaskID"='enroll-task';
  update enrollment set google_token=grant_data->>'token';
  perform set_config('request.jwt.claims',(claims || '{"sub":"a432c8ae-e7a8-43f5-b349-25f217ca1242","session_id":"25e434d4-8324-48fe-b49f-bc1751187022","email":"google@enroll.invalid"}')::text,true);
  assert not exists(select from public."Tasks" where "TaskID"='enroll-task');
  begin
    perform public.taskflow_session(grant_data->>'token','profile');
    assert false;
  exception when sqlstate '28000' then null; end;
  request := public.taskflow_login(null,null,'Region XIII');
  assert request->>'error'='pending' and request ? 'receipt' and not request ? 'token';
  assert public.taskflow_login(null,null,'Region XIII')='{"error":"pending"}'::jsonb;
  perform set_config('request.jwt.claims',(claims || '{"sub":"a432c8ae-e7a8-43f5-b349-25f217ca1243","session_id":"25e434d4-8324-48fe-b49f-bc1751187023","email":"director@enroll.invalid"}')::text,true);
  director_token := public.taskflow_login(null,null,'Region XIII')->>'token';
  perform public.taskflow_session(director_token,'account-status','{"userId":"a432c8ae-e7a8-43f5-b349-25f217ca1242","status":"Active"}');
  assert public.taskflow_approved(request->>'receipt');
  perform set_config('request.jwt.claims',(claims || '{"sub":"a432c8ae-e7a8-43f5-b349-25f217ca1242","session_id":"25e434d4-8324-48fe-b49f-bc1751187022","email":"google@enroll.invalid"}')::text,true);
  assert public.taskflow_login(null,null,'Region XIII') ? 'token';
end $$;
reset role;
set local role anon;
do $$
declare
  log enrollment;
begin
  select * into strict log from enrollment;
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('request.headers',jsonb_build_object('x-taskflow-session',log.employee)::text,true);
  assert exists(select from public."Tasks" where "TaskID"='enroll-task' and "Status"='Received');
  assert (select count("ID") from public."Users" where lower("Email")='staff@enroll.invalid')=1;
  perform public.taskflow_session(log.employee,'edit','{"password":"replacement-pw"}');
  assert public.taskflow_login('enroll-staff','sample-pw','Region XIII')->>'error'='invalid_credentials';
  assert public.taskflow_login('enroll-staff','replacement-pw','Region XIII') ? 'token';
  perform public.taskflow_session(log.director,'account-status','{"userId":"enroll-staff","status":"Deactivated","confirm":"test-only"}');
  assert public.taskflow_login('enroll-staff','replacement-pw','Region XIII')->>'error'='deactivated';
  assert not public.taskflow_approved(log.receipt);
end $$;
reset role;
do $$ begin
  assert not exists(select from taskflow_private.sessions where staff='enroll-staff');
  assert (select "Password" like '$2a$%' from public."Users" where "ID"='enroll-staff');
end $$;
rollback;
