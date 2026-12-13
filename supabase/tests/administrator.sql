-- qa/upgrade.mjs opens a transaction and provisions two identical passes on synthetic data only.
set local plpgsql.check_asserts = on;
insert into public."Users" ("ID","Role","Name","Region","Password")
  select 'test-'||staff,'Director','Test Director',region,'DirectorOnlyExample!' from taskflow_private.regional_admins;
insert into public."Users" ("ID","Role","Name","Region","Password") values
  ('qa-r','Records','Records','Region XIII','RecordsOnlyExample!'),
  ('qa-h','Unit Head','Head','Region XIII','UnitHeadOnlyExample!');
do $$ declare a record;
begin
  assert (select count(*) from public."Users" where "Role"='Administrator')=10;
  for a in select * from taskflow_private.regional_admins loop
    perform taskflow_private.issue_code(a.staff,sha256(convert_to('demo-'||a.staff,'UTF8')));
  end loop;
end $$;
set local role anon;
do $$
declare
  n int; staff text; t text; d text; token text; answer jsonb; who text;
  pass text:='Fresh synthetic passphrase';
  photo text:='data:image/jpeg;base64,'||encode(decode('ffd8ff'||repeat('ee',20)||'ffd9','hex'),'base64');
begin
  foreach n in array array[1,4,5,6,7,8,9,10,11,13] loop
    staff:='R'||n||'dev';
    assert not (public.taskflow_admin_login(staff,'password',null) ? 'token');
    assert not public.taskflow_finish_recovery(staff,'bad',pass);
    assert public.taskflow_finish_recovery(staff,'demo-'||staff,pass);
    assert not public.taskflow_finish_recovery(staff,'demo-'||staff,pass);
    assert not (public.taskflow_login(staff,pass,null) ? 'token');
    assert public.taskflow_register(lower(staff),'Other',null,'Region XIII','somepass')->>'error'='exists';
    t:=public.taskflow_admin_login(staff,pass,null)->>'token';
    assert t is not null;
    perform set_config('request.headers',jsonb_build_object('x-taskflow-session',t)::text,true);
    assert public.taskflow_session(t,'profile')->>'Role'='Administrator';
    assert (select count("ID") from public."Users" where "ID" like 'test-R%dev')=1;
    assert exists(select "ID" from public."Users" where "ID"='test-'||staff);
    foreach who in array array['R1dev','R4dev','R5dev','R6dev','R7dev','R8dev','R9dev','R10dev','R11dev','R13dev'] loop
      if who<>staff then
        begin
          perform public.taskflow_session(t,'account-reset',jsonb_build_object('userId','test-'||who,'confirm',pass));
          assert false;
        exception when raise_exception then assert sqlerrm='Account unavailable.'; end;
      end if;
    end loop;
  end loop;
  assert public.taskflow_session(t,'diagnostics') ? 'events';
  assert exists(select from public."Tasks" where "TaskID"='local-t');
  begin
    insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region") values
      ('bad','local-e','Test','Test','Test','Region XIII');
    assert false;
  exception when insufficient_privilege then null; end;
  begin
    insert into public."TaskHistory"("TaskID","Action","ActorID","Actor") values('local-t','Dispatched',staff,'Test');
    assert false;
  exception when insufficient_privilege then null; end;
  begin
    perform public.taskflow_session(t,'task-edit','{"taskId":"local-t","updates":{"Title":"Test","EmployeeID":"local-d"}}');
    assert false;
  exception when raise_exception then assert sqlerrm='Assignment ownership cannot change.'; end;
  perform public.taskflow_session(t,'task-edit','{"taskId":"local-t","updates":{"Title":"Changed","Priority":"Normal","Category":"General"}}');
  assert exists(select from public."Tasks" where "TaskID"='local-t' and "EmployeeID"='local-e' and "Title"='Changed');
  perform public.taskflow_session(t,'task-archive','{"ids":["local-t"],"archived":true}');
  perform public.taskflow_session(t,'task-archive','{"ids":["local-t"],"archived":false}');
  perform public.taskflow_session(t,'announce','{"title":"Update","body":"Test","recipientIds":["local-d","local-e"]}');
  begin
    perform public.taskflow_session(t,'announce','{"title":"Update","recipientIds":["test-R1dev","local-e"]}');
    assert false;
  exception when raise_exception then assert sqlerrm like 'Choose active%'; end;
  answer:=public.taskflow_register('new-staff','Pending',null,'Region XIII','PendingExample');
  assert answer->>'error'='pending';
  perform public.taskflow_session(t,'account-status',jsonb_build_object('userId','new-staff','confirm',pass,'status','Active'));
  assert public.taskflow_approved(answer->>'receipt');
  perform public.taskflow_session(t,'account-edit',jsonb_build_object('userId','new-staff','confirm',pass,
    'name','Edited Name','role','Unit Head','unit','Research Unit','office','Regional Office','designation','Officer',
    'email','new@example.test','photo',photo,'presence','On Leave','signatory','Test signer'));
  assert exists(select "ID" from public."Users" where "ID"='new-staff' and "Name"='Edited Name' and "Role"='Unit Head'
    and "Unit"='Research Unit' and "Office"='Regional Office' and "Email" is null and "ProfilePic"=photo and "Status"='On Leave');
  token:=public.taskflow_login('new-staff','PendingExample',null)->>'token';
  assert public.taskflow_session(token,'profile')->>'emailChange'='new@example.test';
  perform public.taskflow_session(token,'email-answer','{"address":"new@example.test","accept":true}');
  assert exists(select "ID" from public."Users" where "ID"='new-staff' and "Email"='new@example.test');
  d:=public.taskflow_login('local-d','DirectorFixture9',null)->>'token';
  assert not exists(select "ID" from public."Users" where "ID"='R1dev');
  begin
    perform public.taskflow_session(d,'account-status',jsonb_build_object('userId',staff,'status','Deactivated','confirm','DirectorFixture9'));
    assert false;
  exception when raise_exception then assert sqlerrm='Account unavailable.'; end;
  begin
    perform public.taskflow_session(d,'diagnostics');
    assert false;
  exception when raise_exception then assert sqlerrm='Administrator only.'; end;
  foreach token in array array[t,d,public.taskflow_login('qa-r','RecordsOnlyExample!',null)->>'token',
    public.taskflow_login('qa-h','UnitHeadOnlyExample!',null)->>'token',public.taskflow_login('local-e','ExampleFixture9',null)->>'token'] loop
    perform public.taskflow_session(token,'profile-photo',jsonb_build_object('photo',photo));
    assert public.taskflow_session(token,'profile')->>'ProfilePic'=photo;
    perform public.taskflow_session(token,'profile-photo','{"photo":""}');
    assert public.taskflow_session(token,'profile')->>'ProfilePic'='';
    begin
      perform public.taskflow_session(token,'profile-photo','{"photo":"data:image/svg+xml;base64,abc"}');
      assert false;
    exception when raise_exception then assert sqlerrm like 'Upload a resized%'; end;
  end loop;
  perform public.taskflow_session(t,'account-reset',jsonb_build_object('userId','local-d','confirm',pass));
  assert not (public.taskflow_login('local-d','DirectorFixture9',null) ? 'token');
  begin
    perform public.taskflow_session(d,'profile');
    assert false;
  exception when invalid_authorization_specification then null; end;
end $$;
reset role;
select taskflow_private.issue_code('local-d',sha256(convert_to('demo-reset','UTF8')));
set local role anon;
do $$ begin
  assert public.taskflow_finish_recovery('local-d','demo-reset','New test credential here');
  assert public.taskflow_login('local-d','New test credential here',null) ? 'token';
end $$;
reset role;
rollback;
