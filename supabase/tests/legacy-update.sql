begin;
set local lock_timeout='2s';
set local statement_timeout='12s';
insert into public."Users"("ID","Name","Role","Region","Password","Designation")
values ('tf-qa-app-old','QA old','Employee','Region XIII',extensions.crypt('ExampleUser8',extensions.gen_salt('bf')),'Original'),
       ('tf-qa-app-other','QA other','Director','Region I',null,null);
insert into taskflow_private.sessions(staff,digest)
  select id,sha256(convert_to(id,'UTF8')) from unnest(array['tf-qa-app-old','tf-qa-app-other']) id;
insert into public."Notifications"("UserID","Message","Type","LegacyAndroidUpdate") values
  ('tf-qa-app-old','Test Android update','info',true),('tf-qa-app-other','Other update','info',true),
  ('tf-qa-app-old','Other notice','info',false);
set local role anon;
do $$
declare
  h jsonb := '{"x-taskflow-session":"tf-qa-app-old","origin":"https://localhost"}';
  results jsonb;
begin
  perform set_config('request.headers',h::text,true);
  perform set_config('request.method','GET',true);
  if (select count(*) from public."Notifications" where "LegacyAndroidUpdate")<>1
    or exists(select from public."Notifications" where "UserID"<>'tf-qa-app-old') then
    raise exception 'Android notice missing or exposed to another account'; end if;
  perform set_config('request.method','PATCH',true);
  update public."Notifications" set "IsRead"='TRUE' where "LegacyAndroidUpdate";
  if not found then raise exception 'Legacy notice not readable'; end if;
  perform set_config('request.method','GET',true);
  perform set_config('request.headers',(h || '{"origin":"https://caraga-tms.vercel.app"}'::jsonb)::text,true);
  if exists(select from public."Notifications" where "LegacyAndroidUpdate") then raise exception 'Web duplicate'; end if;
  perform set_config('request.headers',h::text,true);
  perform set_config('request.method','POST',true);
  results := public.taskflow_snapshot()::jsonb->'data'->'notifications';
  if jsonb_array_length(results)<>1 or results->0->>'Message'<>'Other notice' then raise exception 'Snapshot regression'; end if;
  perform public.taskflow_session('tf-qa-app-old','edit','{"name":"Edited name","designation":"New designation"}');
  results := public.taskflow_session('tf-qa-app-old','profile');
  if results->>'Name' is distinct from 'Edited name' or results->>'Designation' is distinct from 'New designation' then
    raise exception 'Personal details did not persist'; end if;
  perform set_config('request.method','DELETE',true);
  delete from public."Notifications" where "LegacyAndroidUpdate";
  if not found then raise exception 'Legacy notice cannot be cleared'; end if;
end $$;
rollback;
