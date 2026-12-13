-- Synthetic legacy records from qa/upgrade.mjs only.
begin;
grant select,insert on storage.objects to anon,authenticated;
insert into storage.objects(bucket_id,name) values
  ('taskflow-files','uploads/example.pdf'),('taskflow-files','uploads/private.pdf');
do $$ declare pw text;
begin
  perform public.taskflow_login('local-e','ExampleFixture9',null);
  select "Password" into pw from public."Users" where "ID"='local-e';
  assert pw like '$2a$%';
  assert public.taskflow_login('local-e',pw,null)->>'error'='invalid_credentials';
  assert public.taskflow_login('local-e','ExampleFixture9',null) ? 'token';
end $$;
set local role anon;
do $$
declare
  t text:=public.taskflow_login('local-e','ExampleFixture9',null)->>'token';
  path text:='staff/local-e/e3252899-6b02-4357-8da0-983ce84cfa3c/new.pdf';
begin
  assert t is not null;
  assert not exists(select "ID" from public."Users");
  assert not exists(select from public."Tasks");
  assert not exists(select from public."Comments");
  assert not exists(select from storage.objects);
  assert not has_column_privilege('anon','public."Users"','Password','select');
  assert not has_function_privilege('anon','public.user_update_status(text,text,text)','execute');
  perform set_config('request.headers',jsonb_build_object('x-taskflow-session',t)::text,true);
  assert exists(select from public."Tasks" where "TaskID"='local-t');
  assert exists(select from public."Comments" where "TaskID"='local-t');
  assert exists(select from storage.objects where name='uploads/example.pdf');
  assert not exists(select from storage.objects where name='uploads/private.pdf');
  insert into storage.objects(bucket_id,name) values ('taskflow-files',path);
  assert exists(select from storage.objects where name=path);
  begin
    insert into storage.objects(bucket_id,name) values ('taskflow-files',replace(path,'local-e','local-d'));
    assert false;
  exception when insufficient_privilege then null; end;
  begin
    insert into public."Comments"("TaskID","SenderName","SenderID","Message")
       values('local-t','Example','local-e','{"files":"uploads/private.pdf"}');
    assert false;
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  assert not exists(select from storage.objects);
end $$;
rollback;
