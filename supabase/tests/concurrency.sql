-- Synthetic records only. Keep these checks transaction-local.
begin;
set local lock_timeout='2s';
set local statement_timeout='12s';
insert into public."Users"("ID","Name","Role","Region") values
  ('tf-qa-origin','QA origin','Records','Region XIII'),
  ('tf-qa-owner','QA owner','Employee','Region XIII'),
  ('tf-qa-away','QA away','Employee','Region I');
insert into taskflow_private.sessions(staff,digest)
  select id,sha256(convert_to(id,'UTF8')) from unnest(array['tf-qa-origin','tf-qa-owner','tf-qa-away']) id;
set local role anon;
do $$
declare
  batch uuid := gen_random_uuid();
  draft jsonb := '[{"TaskID":"tf-qa-job","EmployeeID":"tf-qa-owner","Title":"Test","Instructions":"Check",
    "FileLink":"","Priority":"Normal","Category":"General","PriorityFlags":[],"PurposeCheckboxes":[],"ApprovalAction":""}]';
  msg jsonb := '{"taskId":"tf-qa-job","message":"Hello","preview":"Hello"}';
  reply uuid := gen_random_uuid();
  snapshot jsonb;
begin
  perform set_config('request.headers','{}',true);
  begin
    perform public.taskflow_snapshot();
    raise exception 'Snapshot did not reject missing session';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.taskflow_submit('dispatch',draft,batch);
    raise exception 'Write did not reject missing session';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.headers','{"x-taskflow-session":"tf-qa-origin"}',true);
  begin
    perform public.taskflow_submit('dispatch',draft || '[{"TaskID":"tf-qa-bad","EmployeeID":"tf-qa-away","Title":"Test","Instructions":"Check"}]'::jsonb,batch);
    raise exception 'Accepted an out-of-region recipient';
  exception when insufficient_privilege or not_null_violation then null; end;
  if exists(select from public."Tasks" where "TaskID"='tf-qa-job') then raise exception 'Partial batch'; end if;
  perform public.taskflow_submit('dispatch',draft,batch);
  perform public.taskflow_submit('dispatch',draft,batch);
  perform set_config('request.headers','{"x-taskflow-session":"tf-qa-away"}',true);
  snapshot := public.taskflow_snapshot()::jsonb->'data';
  if snapshot->'tasks' @> '[{"TaskID":"tf-qa-job"}]' or snapshot->'users' @> '[{"ID":"tf-qa-owner"}]'
    or snapshot->'history' @> '[{"TaskID":"tf-qa-job"}]' then raise exception 'Regional data leak'; end if;
  perform set_config('request.headers','{"x-taskflow-session":"tf-qa-owner"}',true);
  perform public.taskflow_submit('status','{"taskId":"tf-qa-job","status":"Received"}');
  perform public.taskflow_submit('status','{"taskId":"tf-qa-job","status":"Received"}');
  perform public.taskflow_submit('chat',msg,reply);
  perform public.taskflow_submit('chat',msg,reply);
  perform public.taskflow_submit('status','{"taskId":"tf-qa-job","status":"Completed"}');
  perform public.taskflow_submit('status','{"taskId":"tf-qa-job","status":"Received"}');
  snapshot := public.taskflow_snapshot()::jsonb;
  if not (snapshot->'data'->'tasks' @> '[{"TaskID":"tf-qa-job","Status":"Completed"}]')
      or jsonb_array_length(snapshot->'data'->'comments')<>1
      or jsonb_array_length(snapshot->'data'->'history')<>3
      or jsonb_array_length(snapshot->'data'->'notifications')<>1
      or public.taskflow_snapshot(snapshot->>'revision')::jsonb ? 'data'
    then raise exception 'Incorrect task, message, history, inbox or revision'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public."Notifications" where "TaskID"='tf-qa-job')<>4
    then raise exception 'Incorrect notification count'; end if;
end $$;
rollback;
