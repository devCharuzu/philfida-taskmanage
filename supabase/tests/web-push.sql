-- Isolated reconstruction or test project only. No delivery requests leave PostgreSQL.
begin;
insert into public."Users"("ID","Name","Role","Password","Region") values
  ('web-actor','Actor','Director','sample','Region I'),
  ('web-user','Recipient','Employee','sample','Region I'),
  ('web-other','Other','Employee','sample','Region I');
insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
  values ('web-work','web-user','Recipient','Assignment','Test','Region I');
set local role anon;
do $$
declare
  actor text := public.taskflow_login('web-actor','sample','Region I')->>'token';
  employee jsonb := public.taskflow_login('web-user','sample','Region I');
  other text := public.taskflow_login('web-other','sample','Region I')->>'token';
  endpoint text := 'https://push.example.invalid/device';
  keys jsonb := jsonb_build_object('auth',repeat('a',22),'p256dh',repeat('b',87));
  note jsonb := '{"UserID":"web-user","Message":"Private content","Type":"chat","TaskID":"web-work"}';
  id integer;
  result jsonb;
begin
  assert not has_function_privilege('anon','public.taskflow_web_claim(text,integer)','execute');
  assert not has_function_privilege('authenticated','public.save_push_subscription(text,text,text,text,text)','execute');
  assert not has_table_privilege('anon','public."PushSubscriptions"','select');
  begin
    perform public.taskflow_web_subscription('invalid',endpoint,keys);
    raise exception 'Unexpected subscription';
  exception when sqlstate '28000' then null; end;
  perform public.taskflow_web_subscription(other,endpoint,keys);
  perform public.taskflow_web_subscription(employee->>'token',endpoint,keys);
  perform public.taskflow_web_subscription(other,endpoint,null);
  id := (public.taskflow_session(actor,'notify',note)->>'ID')::int;
  set local role service_role;
  assert public.taskflow_web_claim(other,id) is null;
  result := public.taskflow_web_claim(actor,id);
  assert result->>'kind'='chat' and result->'subscriptions'->0->>'endpoint'=endpoint;
  assert result::text not like '%Private content%';
  assert public.taskflow_web_claim(actor,id) is null;
  set local role anon;
  perform public.taskflow_revoke((employee->>'revoke')::uuid);
  id := (public.taskflow_session(actor,'notify',note)->>'ID')::int;
  set local role service_role;
  assert public.taskflow_web_claim(actor,id)->'subscriptions'='[]'::jsonb;
  assert not exists(select from public."PushSubscriptions" where "Endpoint"=endpoint);
end $$;
rollback;
