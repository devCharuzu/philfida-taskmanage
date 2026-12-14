-- Isolated upgrade test. The calling transaction has synthetic regional admins.
set local plpgsql.check_asserts=on;
insert into public."Users" ("ID","Role","Name","Region","Password") values
 ('report-r','Records','QA Records','Region XIII','Demo records credential'),
 ('report-h','Unit Head','QA Head','Region XIII','Demo head credential');
select taskflow_private.issue_code(staff,sha256(convert_to('demo-'||staff,'UTF8')))
  from taskflow_private.regional_admins where staff in ('R13dev','R1dev');
set local role anon;
do $$
declare
  t text; admin text; other text;
  employee text:=public.taskflow_login('local-e','ExampleFixture9',null)->>'token';
  director text:=public.taskflow_login('local-d','DirectorFixture9',null)->>'token';
  sample text:=encode(decode('ffd8ff01ffd9','hex'),'base64');
  body jsonb:='{"title":"Test","kind":"Bug","subject":"Example","region":"Region I","author":"other"}';
  example jsonb; detail jsonb;
begin
  assert public.taskflow_finish_recovery('R1dev','demo-R1dev','Fresh synthetic passphrase');
  assert public.taskflow_finish_recovery('R13dev','demo-R13dev','Fresh synthetic passphrase');
  admin := public.taskflow_admin_login('R13dev','Fresh synthetic passphrase',null)->>'token';
  other := public.taskflow_admin_login('R1dev','Fresh synthetic passphrase',null)->>'token';
  begin perform public.taskflow_feedback('invalid','list'); assert false;
  exception when invalid_authorization_specification then null; end;
  begin perform * from taskflow_private.suggestions; assert false;
  exception when insufficient_privilege then null; end;
  begin perform public.taskflow_feedback(admin,'send',body); assert false;
  exception when insufficient_privilege then null; end;
  foreach t in array array[director,public.taskflow_login('report-r','Demo records credential',null)->>'token',
    public.taskflow_login('report-h','Demo head credential',null)->>'token',employee] loop
    assert public.taskflow_feedback(t,'list')='[]';
    example := public.taskflow_feedback(t,'send',body||jsonb_build_object('screenshots',jsonb_build_array(sample,sample,sample,sample,sample)));
    assert public.taskflow_feedback(t,'list')->0->>'attachments'='5';
    assert public.taskflow_feedback(t,'list')->0->>'author'=public.taskflow_session(t,'profile')->>'ID';
  end loop;
  assert public.taskflow_feedback(admin,'count')='4';
  assert jsonb_array_length(public.taskflow_feedback(admin,'list'))=4;
  assert public.taskflow_feedback(other,'list')='[]';
  detail := example||'{"position":5,"status":"Resolved"}'::jsonb;
  assert public.taskflow_feedback(admin,'image',detail)=to_jsonb(sample);
  assert public.taskflow_feedback(employee,'image',detail)=to_jsonb(sample);
  foreach t in array array[director,other] loop
    begin perform public.taskflow_feedback(t,'image',detail); assert false;
    exception when insufficient_privilege then null; end;
    begin perform public.taskflow_feedback(t,'status',detail); assert false;
    exception when insufficient_privilege then null; end;
  end loop;
  assert public.taskflow_feedback(admin,'status',detail)='true';
  assert public.taskflow_feedback(employee,'list')->0->>'status'='Resolved';
  assert public.taskflow_feedback(admin,'count')='3';
  foreach example in array array['{"title":" "}'::jsonb,'{"subject":""}'::jsonb,'{"screenshots":["abcd"]}'::jsonb,
    jsonb_build_object('screenshots',jsonb_build_array(sample,sample,sample,sample,sample,sample))] loop
    begin perform public.taskflow_feedback(employee,'send',body||example); assert false;
    exception when raise_exception then null; end;
  end loop;
  for n in 0..1 loop
    sample := replace(encode(decode('ffd8ff'||repeat('00',5242875+n)||'ffd9','hex'),'base64'),E'\n','');
    begin
      perform public.taskflow_feedback(employee,'send',body||jsonb_build_object('screenshots',jsonb_build_array(sample)));
      assert n=0;
    exception when raise_exception then assert n=1 and sqlerrm='Invalid screenshot.'; end;
  end loop;
  assert jsonb_array_length(public.taskflow_feedback(employee,'list'))=2;
  -- A reviewer, a peer and a different region cannot delete a sender's report,
  -- even if the request supplies that author's ID and region.
  foreach t in array array[admin,director,other] loop
    begin
      perform public.taskflow_feedback(t,'delete',detail||'{"author":"local-e","region":"Region XIII"}'::jsonb);
      assert false;
    exception when insufficient_privilege then null; end;
  end loop;
  begin perform public.taskflow_feedback('invalid','delete',detail); assert false;
  exception when invalid_authorization_specification then null; end;
  assert public.taskflow_feedback(employee,'delete',detail)='true';
  assert jsonb_array_length(public.taskflow_feedback(employee,'list'))=1;
  assert public.taskflow_feedback(admin,'count')='4';
  begin perform public.taskflow_feedback(employee,'delete',detail); assert false;
  exception when insufficient_privilege then null; end;
  begin perform public.taskflow_feedback(admin,'image',detail); assert false;
  exception when insufficient_privilege then null; end;

  foreach t in array array[director,public.taskflow_login('report-r','Demo records credential',null)->>'token',
    public.taskflow_login('report-h','Demo head credential',null)->>'token',employee] loop
    example := public.taskflow_feedback(t,'send',body||'{"kind":"Suggestion"}'::jsonb);
    assert public.taskflow_feedback(t,'delete',example)='true';
    assert public.taskflow_feedback(t,'delete',public.taskflow_feedback(t,'list')->0)='true';
    assert public.taskflow_feedback(t,'list')='[]';
  end loop;
  assert public.taskflow_feedback(admin,'count')='0';
  assert public.taskflow_feedback(admin,'list')='[]';
end $$;
reset role;
-- Administrators may have existing reports under their own ID. A regional
-- change must not let an author delete an out-of-region record.
insert into taskflow_private.suggestions(region,author,author_name,kind,title,subject,attachments)
  values ('Region XIII','R13dev','Test admin','Bug','Own report','Test',0),
         ('Region I','R13dev','Test admin','Bug','Previous region','Test',0);
do $$
declare
  admin text:=public.taskflow_admin_login('R13dev','Fresh synthetic passphrase',null)->>'token';
  previous uuid:=(select id from taskflow_private.suggestions where region='Region I' and author='R13dev');
begin
  assert not exists (select from taskflow_private.suggestion_images);
  assert public.taskflow_feedback(admin,'delete',public.taskflow_feedback(admin,'list')->0)='true';
  begin perform public.taskflow_feedback(admin,'delete',jsonb_build_object('id',previous)); assert false;
  exception when insufficient_privilege then null; end;
end $$;
rollback;
