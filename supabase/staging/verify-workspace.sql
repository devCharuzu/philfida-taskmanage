-- Staging only. No external registrations or deliveries. Always roll back.
begin;
set local plpgsql.check_asserts=on;
insert into public."Users"("ID","Name","Role","Password","Region") values
 ('qaw-d','QA Director','Director','test-only','Region XIII'),
 ('qaw-e','QA Recipient','Employee','test-only','Region XIII'),
 ('qaw-f','QA Other','Employee','test-only','Region XIII'),
 ('qaw-r','QA Remote','Employee','test-only','Region I');
set local role anon;
do $$
declare
 d text:=public.taskflow_login('qaw-d','test-only','Region XIII')->>'token';
 e text:=public.taskflow_login('qaw-e','test-only','Region XIII')->>'token';
 f text:=public.taskflow_login('qaw-f','test-only','Region XIII')->>'token';
 n bigint;
 photo text:='pilot/qaw-d/e3252899-6b02-4357-8da0-983ce84cfa3c/test.jpg';
 args jsonb:='{"title":"Test bulletin","body":"QA","recipientIds":["qaw-e"]}';
 cal jsonb:='{"items":[{"type":"normal","id":"n1","date":"2099-07-01","time":"13:00","title":"Personal"}],
 "schedules":[{"ID":"qaw-t","Type":"travel","StartDate":"2099-07-01","EndDate":"2099-07-02","TravelActivity":"Test"},
 {"ID":"qaw-l","Type":"leave","StartDate":"2099-07-03","EndDate":"2099-07-04","LeaveType":"Vacation"}]}';
begin
 assert d is not null and e is not null and f is not null;
 assert not has_function_privilege('anon','public.create_announcement(text,text,text,text,timestamptz,text[])','execute');
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',d)::text,true);
 insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
 values ('qaw-1','qaw-e','QA Recipient','Test','Test','Region XIII');
 perform public.taskflow_session(d,'task-archive','{"ids":["qaw-1"],"archived":true}');
 assert exists(select from public."Tasks" where "TaskID"='qaw-1' and "Archived"='TRUE');
 perform public.taskflow_session(d,'task-archive','{"ids":["qaw-1"],"archived":false}');
 assert exists(select from public."Tasks" where "TaskID"='qaw-1' and "Archived"='FALSE');
 n:=public.taskflow_session(d,'announce',args||jsonb_build_object('fileLink',photo))::bigint;
 assert exists(select from public."AnnouncementRecipients" where "AnnouncementID"=n and "UserID"='qaw-e');
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',f)::text,true);
 assert not exists(select from public."Announcements" where "ID"=n);
 assert not taskflow_private.pilot_file_visible(photo);
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',e)::text,true);
 assert exists(select from public."Announcements" where "ID"=n);
 assert taskflow_private.pilot_file_visible(photo);
 perform public.taskflow_session(e,'notice-state',jsonb_build_object('id',n,'isRead',true,'archived',true,'dismissed',true));
 assert exists(select from public."AnnouncementRecipients" where "AnnouncementID"=n and "Archived"='TRUE' and "IsRead"='TRUE' and "Dismissed"='TRUE');
 perform public.taskflow_session(e,'notice-state',jsonb_build_object('id',n,'archived',false));
 perform public.taskflow_session(d,'notice-archive',jsonb_build_object('id',n,'archived',true));
 assert not exists(select from public."Announcements" where "ID"=n);
 perform public.taskflow_session(d,'notice-archive',jsonb_build_object('id',n,'archived',false));
 assert exists(select from public."Announcements" where "ID"=n);
 begin perform public.taskflow_session(e,'announce',args); assert false,'employee sent notice'; exception when raise_exception then null; end;
 begin perform public.taskflow_session(d,'announce',args||'{"recipientIds":["qaw-r"]}'); assert false,'region leak'; exception when raise_exception then null; end;
 begin perform public.taskflow_session(e,'task-archive','{"ids":["qaw-1"],"archived":true}'); assert false,'employee archived'; exception when raise_exception then null; end;
 perform public.taskflow_session(e,'calendar-save',cal);
 assert public.taskflow_session(e,'calendar-list') = cal->'items';
 assert public.taskflow_session(d,'calendar-list') = '[]'::jsonb;
 assert public.taskflow_session(d,'schedules') @> '[{"ID":"qaw-t"},{"ID":"qaw-l"}]';
 begin perform public.taskflow_session(e,'save-schedule','{"schedule":{"ID":"qaw-dup","StartDate":"2099-07-01","EndDate":"2099-07-02","Type":"leave"}}');
   assert false,'overlap accepted'; exception when raise_exception then null; end;
 perform public.taskflow_session(e,'calendar-save','{"cancel":["qaw-t","qaw-l"],"remove":["n1"]}');
 assert public.taskflow_session(e,'calendar-list')='[]'::jsonb;
 assert not public.taskflow_session(d,'schedules') @> '[{"ID":"qaw-l"}]';
 begin perform public.taskflow_session(e,'account-delete','{"userId":"qaw-f","confirm":"test-only"}');assert false,'employee deleted'; exception when raise_exception then null; end;
 begin perform public.taskflow_session(d,'account-delete','{"userId":"qaw-r","confirm":"test-only"}');assert false,'wrong region'; exception when raise_exception then null; end;
 begin perform public.taskflow_session(d,'account-delete','{"userId":"qaw-d","confirm":"test-only"}');assert false,'self deletion'; exception when raise_exception then null; end;
 begin perform public.taskflow_session(d,'account-delete','{"userId":"qaw-f","confirm":"wrong"}');assert false,'wrong password'; exception when raise_exception then null; end;
 perform public.taskflow_session(d,'account-status','{"userId":"qaw-f","confirm":"test-only","status":"Deactivated"}');
 begin perform public.taskflow_session(f,'profile');assert false,'old session'; exception when invalid_authorization_specification then null; end;
 perform public.taskflow_session(d,'account-status','{"userId":"qaw-f","confirm":"test-only","status":"Active"}');
 perform public.taskflow_session(d,'account-edit','{"userId":"qaw-f","confirm":"test-only","unit":"Planning Unit","name":"Edited QA","role":"Records"}');
 assert exists(select "ID" from public."Users" where "ID"='qaw-f' and "Name"='Edited QA' and "Role"='Records');
 perform public.taskflow_session(d,'account-delete','{"userId":"qaw-f","confirm":"test-only"}');
 assert not exists(select "ID" from public."Users" where "ID"='qaw-f');
 perform public.taskflow_session(d,'task-archive','{"ids":["qaw-1"],"archived":true}');
 perform public.taskflow_session(d,'task-delete','{"ids":["qaw-1"]}');
 assert not exists(select from public."Tasks" where "TaskID"='qaw-1');
end $$;
reset role;
rollback;
