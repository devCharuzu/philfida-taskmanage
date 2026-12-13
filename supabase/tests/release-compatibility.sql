-- Read-only inventory for a sanitized copy of the existing web backend. No staff
-- values, URLs, keys, tokens or message contents are returned. Compare before
-- and after rehearsal. A true result is a prerequisite, not release approval.
with required(tab, cols) as (values
  ('Users',array['ID','Name','Email','Password','Region','Role','Unit','Office','Designation','AccountStatus','Status','ProfilePic']),
  ('Tasks',array['TaskID','EmployeeID','Region','Deadline','Status','Archived','FileLink']),
  ('Comments',array['ID','TaskID','SenderID','Message','HiddenBy','Unsent']),
  ('TaskHistory',array['TaskID','ActorID','Action']),
  ('Notifications',array['ID','TaskID','Type','IsRead','UserID']),
  ('Announcements',array['ID','SenderID','Region','Archived']),
  ('AnnouncementRecipients',array['AnnouncementID','UserID']),
  ('PushSubscriptions',array['Endpoint','UserID','P256dh','Auth','SessionID']),
  ('android_releases',array['version_code','version_name','minimum_code','bytes','notes','sha256','published']),
  ('PresenceSchedules',array['ID','UserID','Region','Type'])
), contracts(label,signature) as (values
  ('Existing web login','public.login_user(text,text,text)'),
  ('Android and web login','public.taskflow_login(text,text,text)'),
  ('Shared session','public.taskflow_session(text,text,jsonb)'),
  ('Sign out','public.taskflow_revoke(uuid)'),
  ('Registration','public.taskflow_register(text,text,text,text,text)'),
  ('Approval receipt','public.taskflow_approved(text)'),
  ('Chat receipts','public.mark_chat_read(text,text)'),
  ('Browser enrollment','public.taskflow_web_subscription(text,text,jsonb)'),
  ('Browser delivery','public.taskflow_web_claim(text,integer)'),
  ('Password hashing','extensions.crypt(text,text)')
)
select 'Columns and RLS for '||tab as requirement, exists(
  select from pg_tables where schemaname='public' and tablename=tab and rowsecurity
) and not exists(select from unnest(cols) c where not exists(
  select from information_schema.columns where table_schema='public' and table_name=tab and column_name=c
)) as present from required
union all select label, to_regprocedure(signature) is not null from contracts
union all select 'Pilot-only routines absent',to_regprocedure('taskflow_private.pilot_actor()') is null
union all select 'Optional staff email',exists(select from information_schema.columns where table_schema='public'
  and table_name='Users' and column_name='Email' and is_nullable='YES')
union all select 'Private attachment bucket', exists(select from storage.buckets where id='taskflow-files' and not public)
union all select 'Private release bucket', exists(select from storage.buckets where id='taskflow-releases' and not public)
union all select 'Browser sender restricted to the worker', coalesce(
  has_function_privilege('service_role',to_regprocedure('public.taskflow_web_claim(text,integer)'),'execute')
  and not has_function_privilege('anon',to_regprocedure('public.taskflow_web_claim(text,integer)'),'execute')
  and not has_function_privilege('authenticated',to_regprocedure('public.taskflow_web_claim(text,integer)'),'execute')
  and not exists(select from pg_proc p where p.pronamespace='public'::regnamespace
    and p.proname in ('save_push_subscription','delete_push_subscription')
    and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))),false)
order by 1;
