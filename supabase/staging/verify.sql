-- Run on the isolated Android pilot. All rows and mock registrations roll back.
begin;
set local plpgsql.check_asserts = on;
insert into public."Users"("ID","Name","Role","Password","Region") values
 ('pilot-d','Pilot Director','Director','test-only','Region XIII'),
 ('pilot-e','Pilot Employee','Employee','test-only','Region XIII'),
 ('pilot-f','Pilot Other','Employee','test-only','Region XIII');
set local role anon;
do $$
declare
 d jsonb := public.taskflow_login('pilot-d','test-only','Region XIII');
 e jsonb := public.taskflow_login('pilot-e','test-only','Region XIII');
 f jsonb := public.taskflow_login('pilot-f','test-only','Region XIII');
 target text := 'pilot-assignment';
 photo text := 'pilot/pilot-d/e3252899-6b02-4357-8da0-983ce84cfa3c/document.png';
 chat text := 'pilot/pilot-d/e3252899-6b02-4357-8da0-983ce84cfa3c/message.jpg';
begin
 assert d->>'token' is not null and e->>'token' is not null;
 assert not exists(select "ID" from public."Users");
 assert not has_column_privilege('anon','public."Users"','Password','select');
 assert not has_function_privilege('anon','public.save_push_subscription(text,text,text,text,text)','execute');
 assert not has_table_privilege('anon','public."Notifications"','insert');
 assert not has_table_privilege('anon','taskflow_private.devices','select');
 perform public.taskflow_session(e->>'token','register',
   jsonb_build_object('installation','e3252899-6b02-4357-8da0-983ce84cfa3c','tasks',true,'chats',true,
                      'token','synthetic-registration-for-rollback-only'));
 perform public.taskflow_session(e->>'token','test','{"installation":"e3252899-6b02-4357-8da0-983ce84cfa3c"}');
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',d->>'token')::text,true);
 assert taskflow_private.pilot_file_visible(photo);
 assert exists(select "ID" from public."Users" where "ID"='pilot-e');
 insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region","FileLink")
 values (target,'pilot-e','Pilot Employee','Local test','Fixture','Region XIII',photo || '|more.pdf');
 insert into public."TaskHistory"("TaskID","Action","Actor","ActorID") values (target,'Dispatched','Pilot Director','pilot-d');
 insert into public."Comments"("TaskID","SenderName","SenderID","Message") values (target,'Pilot Director','pilot-d',jsonb_build_object('files',chat,'text','Test chat')::text);
 insert into public."Comments"("TaskID","SenderName","SenderID","Message") values (target,'Pilot Director','pilot-d','Plain text');
 perform public.taskflow_session(d->>'token','notify',jsonb_build_object('UserID','pilot-e','Type','task','TaskID',target,'Message','Task'));
 perform public.taskflow_session(d->>'token','notify',jsonb_build_object('UserID','pilot-e','Type','chat','TaskID',target,'Message','Chat'));
 assert not exists(select from public."Notifications" where "TaskID"=target);
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',f->>'token')::text,true);
 assert not exists(select from public."Tasks" where "TaskID"=target);
 assert not taskflow_private.pilot_file_visible(photo);
 assert not taskflow_private.pilot_file_visible(chat);
 assert not exists(select from public."Comments" where "TaskID"=target);
 assert not exists(select from public."Notifications" where "TaskID"=target);
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',e->>'token')::text,true);
 assert taskflow_private.pilot_file_visible(photo);
 assert taskflow_private.pilot_file_visible(chat);
 assert not taskflow_private.pilot_file_visible(photo || '.old');
 assert 2=(select count(*) from public."Notifications" where "TaskID"=target);
 assert 1=(select count(*) from public."TaskHistory" where "TaskID"=target);
 perform public.mark_chat_read(target,'Pilot Employee');
 update public."Tasks" set "Status"='Received',"ReceivedAt"=now() where "TaskID"=target;
 assert found;
 begin
   insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
   values ('not-permitted','pilot-e','Pilot Employee','Test','Test','Region XIII');
   raise exception 'Employee dispatch allowed';
 exception when insufficient_privilege then null; end;
 perform set_config('test.revoke_id',e->>'revoke',true);
end $$;

-- The real worker role may claim events and recheck a registration. Never
-- return or send a token. Roll back the entire transaction, including leases.
reset role;
do $$
begin
 assert 3=(select count(*) from taskflow_private.alerts
   where recipient='pilot-e' and installation='e3252899-6b02-4357-8da0-983ce84cfa3c');
 if exists(select from taskflow_private.alerts where recipient<>'pilot-e' and due<=now()) then
   raise exception 'Wait until other staging jobs have finished';
 end if;
end $$;
set local role service_role;
do $$
declare item record; payload jsonb; kinds text[] := '{}';
begin
 for item in select * from public.taskflow_claim() loop
   payload := public.taskflow_delivery(item.event,item.attempt,'check');
   assert payload->>'token'='synthetic-registration-for-rollback-only';
   kinds := array_append(kinds, payload->>'kind');
 end loop;
 assert cardinality(kinds)=3 and kinds @> array['task','chat','test'];
end $$;
reset role;
set local role anon;
do $$
declare target text := 'pilot-assignment';
begin
 perform public.taskflow_revoke((current_setting('test.revoke_id'))::uuid);
 assert not exists(select from public."Tasks" where "TaskID"=target);
end $$;
reset role;
rollback;
