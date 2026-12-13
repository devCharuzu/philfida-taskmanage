-- Run even during manual testing. Neither claims alerts nor contacts Firebase.
begin;
set local plpgsql.check_asserts = on;
insert into public."Users"("ID","Name","Role","Region","Password") values
  ('phone-d','QA Director','Director','Region XIII','test-only'),
  ('phone-r','QA Records','Records','Region XIII','test-only'),
  ('phone-h','QA Head','Unit Head','Region XIII','test-only'),
  ('phone-e','QA Employee','Employee','Region XIII','test-only'),
  ('phone-other','Other','Employee','Region I','test-only');
do $$
declare
  e jsonb := public.taskflow_login('phone-e','test-only','Region XIII');
  installation uuid := gen_random_uuid();
begin
  perform public.taskflow_session(e->>'token','register',jsonb_build_object('tasks',true,'chats',false,
    'installation',installation,'token','synthetic-phone-rollback-only'));
  perform public.taskflow_session(e->>'token','test',jsonb_build_object('installation',installation));
  insert into taskflow_private.alerts(recipient,session_id,installation,kind,created,due,accepted,attempts) values
    ('phone-e',(e->>'revoke')::uuid,installation,'task',now()-interval '5 seconds',null,now(),1),
    ('phone-e',(e->>'revoke')::uuid,installation,'chat',now()-interval '10 seconds',null,null,2),
    ('phone-e',(e->>'revoke')::uuid,installation,'chat',now()-interval '3 days',null,null,2);
end $$;
set local role anon;
do $$
declare
  director jsonb := public.taskflow_login('phone-d','test-only','Region XIII');
  proof text := director->>'token';
  invalid text;
  info jsonb;
  rows jsonb;
begin
  info := public.taskflow_pilot_phone_status(proof,'phone-e');
  assert info->'channels' = '{"active":1,"tasks":1,"chats":0}'::jsonb;
  rows := info->'recent';
  assert jsonb_array_length(rows) = 3;
  assert rows->0->>'state' = 'pending' and rows->1->>'state' = 'accepted' and rows->2->>'state' = 'stopped';
  assert rows->1->>'kind' = 'task' and rows->1->>'ref' ~ '^[0-9a-f]{24}$';
  assert info=public.taskflow_pilot_phone_status(proof,'phone-e');
  assert (select count(*) from jsonb_object_keys(rows->0))=6;
  assert info::text !~* 'token|installation|session|message|notification|phone-e|synthetic';
  assert not has_table_privilege('anon','taskflow_private.alerts','SELECT');
  begin
    perform public.taskflow_pilot_phone_status(proof,'phone-other');
    assert false,'Cross-region access';
  exception when insufficient_privilege then null; end;
  perform public.taskflow_revoke((director->>'revoke')::uuid);
  foreach invalid in array array[proof, null, 'unknown',
    public.taskflow_login('phone-r','test-only','Region XIII')->>'token',
    public.taskflow_login('phone-h','test-only','Region XIII')->>'token',
    public.taskflow_login('phone-e','test-only','Region XIII')->>'token'] loop
    begin
      perform public.taskflow_pilot_phone_status(invalid,'phone-e');
      assert false,'Unauthorized access';
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
rollback;
