-- Disposable fixtures for the manual-login pilot. All changes roll back.
begin;
set local plpgsql.check_asserts = on;
insert into public."Users"("ID","Name","Role","Password","Unit","Region") values
 ('checks-d','Check Director','Director','test-only','Regional Office','Region XIII'),
 ('checks-r','Check Records','Records','test-only','Regional Office','Region XIII'),
 ('checks-h','Check Head','Unit Head','test-only','Planning Unit','Region XIII'),
 ('checks-e','Check Staff','Employee','test-only','Planning Unit','Region XIII'),
 ('checks-f','Check Staff','Employee','test-only','Research Unit','Region XIII');
set local role anon;
do $$
declare
 d text := public.taskflow_login('checks-d','test-only','Region XIII')->>'token';
 r text := public.taskflow_login('checks-r','test-only','Region XIII')->>'token';
 h text := public.taskflow_login('checks-h','test-only','Region XIII')->>'token';
 e text := public.taskflow_login('checks-e','test-only','Region XIII')->>'token';
 f text := public.taskflow_login('checks-f','test-only','Region XIII')->>'token';
 msg bigint;
 notice bigint;
 office_names text[] := array['Office of the Director General','Administrative Division',
   'Finance Division','Planning Division','Research & Development','Operations Division','Regional Office'];
 unit_names text[] := array['Administrative and Management Unit','Planning Unit','Regulatory Unit',
   'Technical Assistance Unit','Research Unit'];
 staff_role text;
 place text;
 profile jsonb;
begin
 assert d is not null and r is not null and h is not null and e is not null and f is not null;
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',r)::text,true);
 insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region") values
   ('checks-1','checks-e','Check Staff','In unit','Test','Region XIII'),
   ('checks-2','checks-f','Check Staff','Other unit','Test','Region XIII');
 notice := public.taskflow_session(r,'announce','{"title":"From Records","body":"Testing","recipientIds":["checks-d","checks-h"]}')::bigint;
 assert (select count(*) from public."AnnouncementRecipients" where "AnnouncementID"=notice)=2;
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',h)::text,true);
 assert exists(select from public."Announcements" where "ID"=notice);
 assert exists(select from public."Tasks" where "TaskID"='checks-1');
 assert not exists(select from public."Tasks" where "TaskID"='checks-2');
 insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
 values ('checks-3','checks-e','Check Staff','Unit task','Test','Region XIII');
 begin
  insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
  values ('checks-4','checks-f','Check Staff','Other unit','Test','Region XIII');
  assert false,'Head assigned outside unit';
 exception when insufficient_privilege then null; end;
 notice := public.taskflow_session(h,'announce','{"title":"From unit","body":"Testing","recipientIds":["checks-e"]}')::bigint;
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',e)::text,true);
 assert exists(select from public."Announcements" where "ID"=notice);
 update public."Tasks" set "Status"='Received' where "TaskID"='checks-3';
 assert found;
 insert into public."Comments"("TaskID","SenderName","SenderID","Message")
 values ('checks-3','Check Staff','checks-e','QA reply') returning "ID" into msg;
 -- A colleague can have the same display name. Only the staff ID identifies the author.
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',h)::text,true);
 perform public.mark_chat_read('checks-3','Check Head');
 assert exists(select from public."Comments" where "ID"=msg and "HiddenBy"='Check Head');
 perform public.mark_chat_read('checks-3','Another Reader');
 assert exists(select from public."Comments" where "ID"=msg and "HiddenBy"='Check Head');
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',e)::text,true);
 assert not has_function_privilege('anon','public.unsend_comment(bigint,text,text)','execute');
 perform public.taskflow_session(e,'unsend',jsonb_build_object('commentId',msg));
 assert exists(select from public."Comments" where "ID"=msg and "Unsent" and "Message"='');
 perform public.taskflow_session(e,'unsend',jsonb_build_object('commentId',msg));
 foreach e in array array[d,r,h,f] loop
   begin
    perform public.taskflow_session(e,'unsend',jsonb_build_object('commentId',msg));
    assert false,'Non-owner was allowed to unsend';
   exception when insufficient_privilege then null; end;
 end loop;
 perform public.taskflow_session(r,'task-archive','{"ids":["checks-1","checks-3"],"archived":true}');
 perform public.taskflow_session(d,'task-archive','{"ids":["checks-1","checks-3"],"archived":false}');
 assert (select count(*) from public."Tasks" where "TaskID" in ('checks-1','checks-3') and "Archived"='FALSE')=2;
 -- Use the Director editor, then sign in again as the reassigned account.
 -- Check all locations offered by the role selector, including both Records lists.
 perform set_config('request.headers',jsonb_build_object('x-taskflow-session',d)::text,true);
 foreach staff_role in array array['Employee','Unit Head','Records','Director'] loop
   foreach place in array (case staff_role when 'Records' then office_names || unit_names
     when 'Director' then office_names else unit_names end) loop
     perform public.taskflow_session(d,'account-edit',jsonb_build_object(
       'userId','checks-f','confirm','test-only','name','Check Staff','role',staff_role,
       'unit',place,'designation','Test position'));
     f := public.taskflow_login('checks-f','test-only','Region XIII')->>'token';
     profile := public.taskflow_session(f,'profile');
     assert profile @> jsonb_build_object('Role',staff_role,'Unit',place,'Office',place,
       'Designation','Test position');
   end loop;
 end loop;
end $$;
rollback;
