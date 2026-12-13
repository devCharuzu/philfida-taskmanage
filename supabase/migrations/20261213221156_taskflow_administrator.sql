-- Regional administrators. Provisioning and private code delivery are separate operations.
alter table public."Users" drop constraint "Users_Role_check";
alter table public."Users" add constraint "Users_Role_check"
  check ("Role" in ('Director','Unit Head','Employee','Records','Administrator'));
create unique index one_regional_administrator on public."Users" ("Region") where "Role"='Administrator';

create table taskflow_private.regional_admins (
  staff text primary key, region text unique not null,
  attempts integer not null default 0, retry_after timestamptz
);
insert into taskflow_private.regional_admins(staff,region) values
  ('R1dev','Region I'),('R4dev','Region IV'),('R5dev','Region V'),('R6dev','Region VI'),
  ('R7dev','Region VII'),('R8dev','Region VIII'),('R9dev','Region IX'),('R10dev','Region X'),
  ('R11dev','Region XI'),('R13dev','Region XIII');

create table taskflow_private.admin_audit (
  id bigint generated always as identity primary key, at_time timestamptz not null default now(),
  region text not null, actor text not null, action text not null, subject text, outcome text not null default 'OK'
);
create table taskflow_private.recovery (
  staff text primary key references public."Users"("ID") on delete cascade,
  region text not null, digest bytea, expires timestamptz not null, attempts integer not null default 0
);
create table taskflow_private.email_changes (
  staff text primary key references public."Users"("ID") on delete cascade,
  region text not null, previous text, proposed text, expires timestamptz not null default now()+interval '24 hours'
);
alter table taskflow_private.admin_audit enable row level security;
alter table taskflow_private.regional_admins enable row level security;
alter table taskflow_private.recovery enable row level security;
alter table taskflow_private.email_changes enable row level security;
revoke all on taskflow_private.regional_admins,taskflow_private.admin_audit,taskflow_private.recovery,
  taskflow_private.email_changes from public,anon,authenticated;

-- Exclude protected accounts from old clients' dispatch lists, including "select all".
create policy staff_reserved_accounts on public."Users" as restrictive for select to anon,authenticated
  using ("Role"<>'Administrator' or "ID"=(select taskflow_private.staff_actor()->>'id'));
create policy staff_history_admin on public."TaskHistory" as restrictive for insert to anon,authenticated
  with check ((select taskflow_private.staff_actor()->>'role')<>'Administrator' or "Action" in ('Edited','Archived','Restored'));

-- Block enrollment of reserved IDs, including case variants, even before provisioning.
create function taskflow_private.guard_admin() returns trigger language plpgsql set search_path='' as $$
begin
  if new."Role"='Administrator' then
    if not exists(select from taskflow_private.regional_admins where staff=new."ID" and region=new."Region")
    then raise exception 'Invalid regional account'; end if;
    if tg_op='UPDATE' and new."Password" is distinct from old."Password" and
       (length(new."Password")<15 or lower(new."Password") like '%password%' or
        lower(new."Password") like '%'||lower(new."ID")||'%' or new."Password" ~ '(.)\1{5}')
    then raise exception 'Use a unique passphrase of at least 15 characters without your ID or the word password.'; end if;
  elsif exists(select from taskflow_private.regional_admins where lower(staff)=lower(replace(new."ID",' ','')))
    then raise exception 'Reserved staff ID';
  end if;
  return new;
end $$;
revoke all on function taskflow_private.guard_admin from public,anon,authenticated;
create trigger admin_identity before insert or update of "Role","Region","ID","Password" on public."Users"
  for each row execute function taskflow_private.guard_admin();

-- Provisioning is deliberately outside the client API. Codes are generated on the operator's
-- machine. Only a SHA-256 digest passes through the database command and migration log.
create function taskflow_private.issue_code(target text, code_hash bytea)
returns void language plpgsql set search_path='' as $$
declare u public."Users";
begin
  select * into strict u from public."Users" where "ID"=target for update;
  if octet_length(code_hash) is distinct from 32 then raise exception 'Invalid digest'; end if;
  if u."Role"='Administrator' then
    update public."Users" set "AccountStatus"='Deactivated' where "ID"=target;
    delete from taskflow_private.sessions where staff=target;
  elsif not exists(select from taskflow_private.recovery where staff=target and region=u."Region" and expires>now())
    then raise exception 'A regional Administrator must first request a reset.'; end if;
  insert into taskflow_private.recovery(staff,region,digest,expires)
    values(target,u."Region",code_hash,now()+interval '30 minutes')
    on conflict(staff) do update set digest=excluded.digest,region=excluded.region,expires=excluded.expires,attempts=0;
  insert into taskflow_private.admin_audit(region,actor,action,subject)
    values(u."Region",'Operator','code-issued',target);
end $$;
revoke all on function taskflow_private.issue_code from public,anon,authenticated;

create function taskflow_private.finish_recovery(staff_id text, code text, pass text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u public."Users"; ticket taskflow_private.recovery;
begin
  select * into u from public."Users" where "ID"=staff_id for update;
  select * into ticket from taskflow_private.recovery where staff=staff_id and region=u."Region"
    and digest is not null and expires>now() and attempts<5 for update;
  if not found then return false; end if;
  if ticket.digest is distinct from sha256(convert_to(btrim(code),'UTF8')) then
    update taskflow_private.recovery set attempts=attempts+1 where staff=staff_id;
    insert into taskflow_private.admin_audit(region,actor,action,subject,outcome)
      values(u."Region",'Signed out','code-check',staff_id,'Denied');
    return false;
  end if;
  if pass is null or length(pass)<15 or lower(pass) like '%password%' or pass ~ '(.)\1{5}' or
     taskflow_private.password_matches(u."Password",pass) then
    raise exception 'Choose a different, unique passphrase of at least 15 characters.'; end if;
  -- The existing taskflow_change_password trigger hashes this exactly once.
  update public."Users" set "Password"=pass, "UpdatedAt"=now(),
    "AccountStatus"=case when "Role"='Administrator' then 'Active' else "AccountStatus" end where "ID"=staff_id;
  delete from taskflow_private.sessions where staff=staff_id;
  delete from taskflow_private.recovery where staff=staff_id;
  update taskflow_private.regional_admins set attempts=0,retry_after=null where staff=staff_id;
  insert into taskflow_private.admin_audit(region,actor,action,subject)
    values(u."Region",staff_id,'password-set',staff_id);
  return true;
end $$;
create function public.taskflow_finish_recovery(p_id text,p_code text,p_password text)
returns boolean language sql security invoker set search_path='' as $$
  select taskflow_private.finish_recovery(p_id,p_code,p_password)
$$;

-- Old staff clients have no Administrator workspace. Keep their login contracts unchanged.
CREATE OR REPLACE FUNCTION public.login_user(
  p_id       text,
  p_password text,
  p_region   text DEFAULT NULL
)
RETURNS TABLE (
  "ID" text, "Name" text, "Email" text, "Role" text, "Unit" text,
  "Office" text, "Designation" text, "ProfilePic" text, "Status" text,
  "AccountStatus" text, "Region" text,
  "SignatoryName" text, "SignatoryDesignation" text,
  login_error text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rec public."Users"%ROWTYPE;
BEGIN
  -- Alias the table: RETURNS TABLE declares output variables named "ID",
  -- "Name", etc., so an unqualified "ID" here is ambiguous (Postgres 42702).
  SELECT * INTO rec FROM public."Users" u WHERE u."ID" = btrim(p_id) AND u."Role"<>'Administrator';

  -- Same message whether the ID is unknown or the password is wrong, so this
  -- cannot be used to enumerate which employee IDs exist.
  IF NOT FOUND OR NOT taskflow_private.password_matches(rec."Password",p_password) THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, 'invalid_credentials'::text;
    RETURN;
  END IF;

  IF p_region IS NOT NULL AND rec."Region" IS NOT NULL AND rec."Region" <> p_region THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, 'invalid_region'::text;
    RETURN;
  END IF;

  IF rec."AccountStatus" = 'Pending' THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, 'pending'::text;
    RETURN;
  END IF;

  IF rec."AccountStatus" = 'Deactivated' THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::text, NULL::text, NULL::text, 'deactivated'::text;
    RETURN;
  END IF;

  RETURN QUERY SELECT rec."ID", rec."Name", rec."Email", rec."Role", rec."Unit",
                      rec."Office", rec."Designation", rec."ProfilePic", rec."Status",
                      rec."AccountStatus", rec."Region",
                      rec."SignatoryName", rec."SignatoryDesignation", NULL::text;
END;
$$;
create function taskflow_private.admin_login(staff_id text,pass text,region_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a taskflow_private.regional_admins; u public."Users"; result jsonb;
begin
  select * into a from taskflow_private.regional_admins where staff=staff_id for update;
  if not found or a.retry_after>now() or (region_name is not null and region_name<>a.region)
    then return '{"error":"invalid_credentials"}'; end if;
  select * into u from public."Users" where "ID"=a.staff and "Role"='Administrator'
    and "AccountStatus"='Active' and "Region"=a.region for share;
  if not found then return '{"error":"invalid_credentials"}'; end if;
  result := taskflow_private.login(staff_id,pass,a.region);
  if result ? 'token' then
    update taskflow_private.regional_admins set attempts=0,retry_after=null where staff=staff_id;
  else
    update taskflow_private.regional_admins set attempts=(attempts+1)%5,
      retry_after=case when attempts>=4 then now()+interval '5 minutes' end where staff=staff_id;
  end if;
  insert into taskflow_private.admin_audit(region,actor,action,outcome)
    values(a.region,a.staff,'sign-in',case when result ? 'token' then 'OK' else 'Denied' end);
  return result;
end $$;
create function public.taskflow_admin_login(p_id text,p_password text,p_region text)
returns jsonb language sql security invoker set search_path='' as $$
  select taskflow_private.admin_login(p_id,p_password,p_region)
$$;
revoke all on function public.taskflow_admin_login,taskflow_private.admin_login,
  public.taskflow_finish_recovery,taskflow_private.finish_recovery from public,anon,authenticated;
grant execute on function public.taskflow_admin_login,taskflow_private.admin_login,
  public.taskflow_finish_recovery,taskflow_private.finish_recovery to anon,authenticated;


create or replace function taskflow_private.sign_in(p_id text,p_password text,p_region text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u public."Users";
begin
  if p_id is not null then
    select * into u from public."Users" where "ID"=btrim(p_id) for update;
    if found and u."Role"='Administrator' then return '{"error":"invalid_credentials"}'; end if;
    if found and u."AccountStatus"='Active' and (p_region is null or p_region=u."Region")
      and u."Password" not like '$2a$%' and octet_length(u."Password")<=72
      and taskflow_private.password_matches(u."Password",p_password) then
      update public."Users" set "Password"="Password" where "ID"=u."ID";
    end if;
  end if;
  return taskflow_private.login(p_id,p_password,p_region);
end $$;

create or replace function taskflow_private.login(p_id text, p_password text, p_region text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account_row public."Users";
  address text;
  google_id uuid;
  full_name text;
  secret text := gen_random_uuid()::text || gen_random_uuid()::text;
  revoke_id uuid;
begin
  if p_id is null then
    address := taskflow_private.google_email();
    if address is null then return '{"error":"invalid_credentials"}'; end if;
    google_id := (auth.jwt()->>'session_id')::uuid;
    select * into account_row from public."Users" where lower(btrim("Email"))=address for share;
    if found and account_row."Role"='Administrator' then return '{"error":"invalid_credentials"}'; end if;
    if not found then
      select left(coalesce(nullif(btrim(identity_data->>'full_name'),''),split_part(address,'@',1)),120)
        into full_name from auth.identities where user_id=auth.uid() and provider='google';
      return taskflow_private.request_account(auth.uid()::text,full_name,address,p_region,null);
    end if;
  else
    select * into account_row from public."Users" where "ID"=btrim(p_id) for share;
    if not found or not taskflow_private.password_matches(account_row."Password",p_password) then
      return '{"error":"invalid_credentials"}';
    end if;
    if p_region is not null and account_row."Region"<>p_region then return '{"error":"invalid_region"}'; end if;
  end if;
  if account_row."AccountStatus"='Pending' then return '{"error":"pending"}'; end if;
  if account_row."AccountStatus" is distinct from 'Active' then return '{"error":"deactivated"}'; end if;
  delete from taskflow_private.sessions where staff = account_row."ID" and expires <= now();
  insert into taskflow_private.sessions(digest,staff,google_session)
    values (sha256(convert_to(secret,'UTF8')),account_row."ID",google_id) returning id into revoke_id;
  return jsonb_build_object('token',secret,'revoke',revoke_id);
end $$;

create or replace function taskflow_private.request_account(staff_id text, full_name text, email_address text,
  region_name text, password_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  receipt text := gen_random_uuid()::text;
begin
  if exists(select from taskflow_private.regional_admins a where lower(a.staff)=lower(staff_id))
    then return '{"error":"exists"}'; end if;
  if staff_id is null or staff_id !~ '^[A-Za-z0-9_-]{1,64}$'
    or full_name is null or length(full_name) not between 1 and 120 or full_name ~ '[[:cntrl:]]'
    or (email_address is not null and (length(email_address)>254 or email_address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'))
    then return '{"error":"invalid_details"}'; end if;
  if not exists(select from public."Users" where "Role" in ('Director','Administrator') and "AccountStatus"='Active'
      and "Region"=region_name) then return '{"error":"region_unavailable"}'; end if;
  insert into public."Users" ("ID","Name","Email","Region","Password","Role","AccountStatus")
    values(staff_id,full_name,email_address,region_name,password_hash,'Employee','Pending')
    on conflict do nothing;
  if not found then return '{"error":"exists"}'; end if;
  delete from taskflow_private.approval_receipts where expires<=now();
  insert into taskflow_private.approval_receipts(staff,digest)
    values(staff_id,sha256(convert_to(receipt,'UTF8')));
  insert into public."Notifications"("UserID","Message","Type")
    select "ID",'New account pending approval: '||full_name||' (ID: '||staff_id||')','info'
    from public."Users" where "Region"=region_name and "Role" in ('Director','Administrator') and "AccountStatus"='Active';
  return jsonb_build_object('error','pending','isNew',true,'receipt',receipt);
end $$;

create or replace function taskflow_private.can_open(staff_id text, task_id text)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public."Users" u join public."Tasks" t on t."Region" = u."Region"
    join public."Users" owner on owner."ID" = t."EmployeeID" and owner."Region" = t."Region"
    where u."ID" = staff_id and u."AccountStatus" = 'Active' and t."TaskID" = task_id
      and t."Archived" = 'FALSE' and (
        u."ID" = t."EmployeeID" or u."Role" in ('Director','Records','Administrator')
        or (u."Role" = 'Unit Head' and coalesce(nullif(u."Unit",''),nullif(u."Office",''))
            in (owner."Unit",owner."Office"))
      )
  )
$$;

alter policy staff_read_assignments on public."Tasks" using (
  "Region"=(select taskflow_private.staff_actor()->>'region') and (
    "EmployeeID"=(select taskflow_private.staff_actor()->>'id')
    or (select taskflow_private.staff_actor()->>'role') in ('Director','Records','Administrator')
    or ((select taskflow_private.staff_actor()->>'role')='Unit Head' and exists (
      select from public."Users" u where u."ID"="EmployeeID" and
        (select taskflow_private.staff_actor()->>'unit') in (u."Unit",u."Office")))));

CREATE OR REPLACE FUNCTION public.create_announcement(
  p_sender_id   text,
  p_title       text,
  p_body        text,
  p_file_link   text,
  p_expires_at  timestamptz,
  p_recipients  text[]
)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  snd public."Users"%ROWTYPE;
  new_id bigint;
  r text;
BEGIN
  SELECT * INTO snd FROM public."Users" u WHERE u."ID" = p_sender_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'sender not found'; END IF;
  IF snd."Role" NOT IN ('Director','Records','Unit Head','Administrator') THEN
    RAISE EXCEPTION 'not allowed to post announcements';
  END IF;
  IF coalesce(btrim(p_title),'') = '' THEN RAISE EXCEPTION 'title is required'; END IF;
  IF p_recipients IS NULL OR array_length(p_recipients,1) IS NULL THEN
    RAISE EXCEPTION 'select at least one recipient';
  END IF;

  INSERT INTO public."Announcements"
    ("Title","Body","FileLink","SenderID","SenderName","SenderRole","Region","ExpiresAt")
  VALUES (btrim(p_title), coalesce(p_body,''), coalesce(p_file_link,''),
          snd."ID", snd."Name", snd."Role", coalesce(snd."Region",'Region I'), p_expires_at)
  RETURNING "ID" INTO new_id;

  FOREACH r IN ARRAY p_recipients LOOP
    INSERT INTO public."AnnouncementRecipients" ("AnnouncementID","UserID")
    VALUES (new_id, r)
    ON CONFLICT ("AnnouncementID","UserID") DO NOTHING;
  END LOOP;

  RETURN new_id;
END;
$$;

create or replace function public._taskflow_verify_director_actor(p_director_id text,p_director_password text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public."Users" u where u."ID"=p_director_id and u."Role" in ('Director','Administrator')
    and u."AccountStatus"='Active' and (
      taskflow_private.password_matches(u."Password",p_director_password)
      or (u."Role"='Director' and lower(btrim(u."Email"))=taskflow_private.google_email())
    )) then raise exception 'Director authorization failed'; end if;
end $$;

-- Called only by the verified workspace entry point, under the actor's locked session.
create function taskflow_private.manage_staff(actor jsonb, op text, args jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  target public."Users";
  manager text := actor->>'ID';
  area text := actor->>'Region';
  admin boolean := actor->>'Role'='Administrator';
  address text := nullif(lower(btrim(args->>'email')),'');
  picture text := args->>'photo';
  pending boolean := false;
begin
  if actor->>'Role' not in ('Administrator','Director') or args->>'userId'=manager or nullif(area,'') is null
    then raise exception 'Select another regional staff account.'; end if;
  select * into target from public."Users" where "ID"=args->>'userId' and "Region"=area and "Role"<>'Administrator' for update;
  if not found then raise exception 'Account unavailable.'; end if;
  if op='account-details' and admin then
    return jsonb_build_object('signatory',target."SignatoryName",'signatoryTitle',target."SignatoryDesignation",
      'status',target."Status",'manual',nullif(target."Password",'') is not null,
      'lastReset',(select max(at_time) from taskflow_private.admin_audit where region=area and
        subject=target."ID" and action='password-set'),
      'pendingReset',exists(select from taskflow_private.recovery where staff=target."ID" and expires>now()));
  end if;
  if actor->>'authMethod'='manual' and not exists(select from public."Users" u where u."ID"=manager and
    taskflow_private.password_matches(u."Password",args->>'confirm'))
    then raise exception 'Incorrect confirmation password.'; end if;
  if op='account-status' then
    if coalesce(args->>'status','') not in ('Active','Deactivated') then raise exception 'Invalid status.'; end if;
    if target."AccountStatus"=args->>'status' then return 'true'; end if;
    perform public.director_set_account_status(manager,args->>'confirm',target."ID",args->>'status');
    if args->>'status'='Active' then
      insert into public."Notifications"("UserID","Message","Type") values (target."ID",'Your account is active.','info');
    end if;
  elsif op='account-edit' then
    if nullif(btrim(args->>'name'),'') is null or length(args->>'name')>120 or
      coalesce(args->>'role','') not in ('Director','Unit Head','Records','Employee') or
      (not admin and nullif(btrim(args->>'unit'),'') is null) or
      (address is not null and (length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'))
      then raise exception 'Check name, email, role and location.'; end if;
    if admin then
      if args->>'updated' is not null and target."UpdatedAt" is distinct from (args->>'updated')::timestamptz
        then raise exception 'This account changed. Reopen the editor and try again.'; end if;
      if args->>'presence' is not null and args->>'presence' not in ('Available','Official Travel','On Leave')
        then raise exception 'Invalid presence.'; end if;
      -- Google sign-in uses the email address. The owner must approve a new binding.
      if address is distinct from nullif(lower(btrim(target."Email")),'') then
        if address is null and nullif(target."Password",'') is null then raise exception 'Google accounts need an email.'; end if;
        insert into taskflow_private.email_changes(staff,region,previous,proposed)
          values(target."ID",area,target."Email",address)
          on conflict(staff) do update set previous=excluded.previous, proposed=excluded.proposed, expires=excluded.expires;
        insert into public."Notifications"("UserID","Message","Type")
          values(target."ID",'Confirm your requested email change in My profile.','info');
        pending:=true;
      end if;
      update public."Users" set "Unit"=btrim(coalesce(args->>'unit','')), "Role"=args->>'role',
        "Office"=btrim(coalesce(args->>'office',"Office")), "ProfilePic"=coalesce(picture,"ProfilePic"),
        "Status"=coalesce(args->>'presence',"Status"),"SignatoryName"=btrim(coalesce(args->>'signatory',"SignatoryName")),
        "SignatoryDesignation"=btrim(coalesce(args->>'signatoryTitle',"SignatoryDesignation"))
        where "ID"=target."ID";
    else
      perform public.director_update_user_role(manager,args->>'confirm',target."ID",args->>'role',args->>'unit');
    end if;
    update public."Users" set "Name"=btrim(args->>'name'),"Designation"=btrim(coalesce(args->>'designation','')),
      "Email"=case when admin then "Email" else address end,"UpdatedAt"=now() where "ID"=target."ID";
    update public."PresenceSchedules" set "EmployeeName"=btrim(args->>'name') where "UserID"=target."ID" and "Region"=area;
    update public."Tasks" set "EmployeeName"=btrim(args->>'name') where "EmployeeID"=target."ID" and "Region"=area;
  elsif op='account-delete' then
    perform public.director_delete_user(manager,args->>'confirm',target."ID");
  elsif op='account-reset' and admin then
    if nullif(target."Password",'') is null then raise exception 'This account uses Google recovery.'; end if;
    -- Burn the old login immediately. Only the separate agency handoff can complete a reset.
    update public."Users" set "Password"=gen_random_uuid()::text||gen_random_uuid()::text where "ID"=target."ID";
    insert into taskflow_private.recovery(staff,region,expires) values(target."ID",area,now()+interval '24 hours')
      on conflict(staff) do update set digest=null, expires=excluded.expires, attempts=0;
    delete from taskflow_private.email_changes where staff=target."ID";
  elsif op<>'account-revoke' or not admin then
    raise exception 'Unsupported account operation.';
  end if;
  if op<>'account-edit' or target."Role"<>args->>'role' or target."Unit" is distinct from args->>'unit'
    or target."Office" is distinct from coalesce(args->>'office',args->>'unit') or (not admin and address is distinct from target."Email")
  then delete from taskflow_private.sessions where staff=target."ID"; end if;
  insert into taskflow_private.admin_audit(region,actor,action,subject)
    values(area,manager,op||coalesce(' '||(case when op='account-status' then args->>'status' end),''),target."ID");
  return jsonb_build_object('emailPending',pending);
end $$;
revoke all on function taskflow_private.manage_staff from public,anon,authenticated;

create function taskflow_private.diagnostics(area text) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('checkedAt',now(),
    'sessions',(select count(*) from taskflow_private.sessions s join public."Users" u on u."ID"=s.staff
      where u."Region"=area and taskflow_private.valid_session(s)),
    'alerts',(select jsonb_build_object('accepted',count(*) filter(where a.accepted is not null),
      'waiting',count(*) filter(where a.due is not null and a.accepted is null))
      from taskflow_private.alerts a join public."Users" u on u."ID"=a.recipient
      where u."Region"=area and a.created>=now()-interval '24 hours'),
    'events',(select coalesce(jsonb_agg(e),'[]') from
      (select at_time,actor,action,subject,outcome from taskflow_private.admin_audit
        where region=area order by id desc limit 30) e))
$$;
revoke all on function taskflow_private.diagnostics from public,anon,authenticated;

create or replace function taskflow_private.workspace_action(p_token text, p_action text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor jsonb;
  staff_id text;
  region_name text;
  recipients text[];
  notice_id bigint;
  assignment public."Tasks";
  payload jsonb;
  ids text[];
  changed integer;
  answer jsonb;
begin
  if not exists(select from taskflow_private.sessions s
    where s.digest=sha256(convert_to(p_token,'UTF8')) and taskflow_private.request_matches(s)) then
    raise exception 'Sign in again.' using errcode='28000';
  end if;
  actor := taskflow_private.session_action(p_token,'profile','{}');
  staff_id := actor->>'ID';
  region_name := actor->>'Region';

  if p_action in ('account-edit','account-status','account-delete','account-reset','account-revoke','account-details') then
    return taskflow_private.manage_staff(actor,p_action,p_input);
  elsif p_action='profile-photo' then
    if p_input->>'photo' is null then raise exception 'Choose a photo.'; end if;
    update public."Users" set "ProfilePic"=p_input->>'photo',"UpdatedAt"=now()
      where "ID"=staff_id and "Region"=region_name;
    if not found then raise exception 'Account unavailable.'; end if;
    return 'true';
  elsif p_action='profile' then
    return actor || coalesce((select jsonb_build_object('emailChange',proposed) from taskflow_private.email_changes
      where staff=staff_id and region=region_name and previous is not distinct from actor->>'Email' and expires>now()),'{}');
  elsif p_action='email-answer' then
    delete from taskflow_private.email_changes where staff=staff_id and region=region_name and expires>now()
      and previous is not distinct from actor->>'Email' and proposed is not distinct from p_input->>'address'
      returning jsonb_build_object('address',proposed) into payload;
    if not found then raise exception 'This request has expired or changed.'; end if;
    if p_input->>'accept'='true' then
      update public."Users" set "Email"=payload->>'address',"UpdatedAt"=now()
        where "ID"=staff_id and "Email" is not distinct from actor->>'Email';
      if not found then raise exception 'Address changed. Sign in again.'; end if;
      delete from taskflow_private.sessions where staff=staff_id;
    end if;
    insert into taskflow_private.admin_audit(region,actor,action,subject)
      values(region_name,staff_id,case when p_input->>'accept'='true' then 'email-confirmed' else 'email-declined' end,staff_id);
    return 'true';
  elsif p_action='diagnostics' then
    if actor->>'Role' is distinct from 'Administrator' then raise exception 'Administrator only.'; end if;
    insert into taskflow_private.admin_audit(region,actor,action) values(region_name,staff_id,'diagnostics');
    return taskflow_private.diagnostics(region_name);
  end if;
  if actor->>'Role'='Administrator' then
    if p_action='notify' and (p_input->>'Type') is distinct from 'chat' then raise exception 'No dispatch access.'; end if;
    if p_action='task-edit' and ((p_input->'updates') - array['Title','Instructions','Priority','Category','Deadline','FileLink'])<>'{}'::jsonb
      then raise exception 'Assignment ownership cannot change.'; end if;
    if p_action in ('task-edit','task-archive','task-delete','announce','notice-archive','test','edit') then
      insert into taskflow_private.admin_audit(region,actor,action,subject)
        values(region_name,staff_id,p_action,coalesce(p_input->>'taskId',p_input->>'ids',p_input->>'id'));
    end if;
    if p_action='edit' and nullif(p_input->>'password','') is not null then
      perform taskflow_private.session_action(p_token,p_action,p_input);
      delete from taskflow_private.sessions where staff=staff_id;
      return 'true';
    end if;
  end if;
  if p_action not in ('unsend','announce','notice-state','notice-archive','task-edit','task-archive','task-delete',
      'calendar-list','calendar-save','schedules') then
    return taskflow_private.session_action(p_token,p_action,p_input);
  end if;
  case
  when p_action='unsend' then
    -- Resolve the sender from this session even when two users have the
    -- same display name. Never grant clients the legacy ID-based RPC.
    update public."Comments" c set "Message"='', "Unsent"=true
      where c."ID"=(p_input->>'commentId')::bigint and c."SenderID"=staff_id
        and taskflow_private.can_open(staff_id,c."TaskID");
    if not found then raise exception 'Message unavailable.' using errcode='42501'; end if;
  when p_action='announce' then
    select array_agg(distinct value) into recipients from jsonb_array_elements_text(p_input->'recipientIds');
    if recipients is null or exists (
      select from unnest(recipients) id where not exists (
        select from public."Users" u where u."ID"=id and u."AccountStatus"='Active'
          and u."ID"<>staff_id and u."Region"=region_name)
    ) then raise exception 'Choose active recipients in your region.'; end if;
    if (p_input->>'expiresAt')::timestamptz <= now() then raise exception 'Choose a future expiry.'; end if;
    if exists (select from unnest(string_to_array(p_input->>'fileLink','|')) path
      where split_part(path,'/',2)<>staff_id or split_part(path,'/',1)<>'staff')
      then raise exception 'Invalid attachment.'; end if;
    return to_jsonb(public.create_announcement(staff_id,p_input->>'title',p_input->>'body',
      p_input->>'fileLink',(p_input->>'expiresAt')::timestamptz,recipients));
  when p_action in ('notice-state','notice-archive') then
    notice_id := (p_input->>'id')::bigint;
    if not exists (select from public."Announcements" a where a."ID"=notice_id and a."Region"=region_name)
      then raise exception 'Announcement unavailable.'; end if;
    if p_action='notice-state' then
      if not exists (select from public."AnnouncementRecipients" r where r."AnnouncementID"=notice_id
                     and r."UserID"=staff_id) then raise exception 'Not a recipient.'; end if;
      perform public.set_announcement_state(notice_id,staff_id,(p_input->>'isRead')::boolean,
        (p_input->>'dismissed')::boolean,(p_input->>'archived')::boolean);
    else
      perform public.archive_announcement(notice_id,staff_id,(p_input->>'archived')::boolean);
    end if;
  when p_action='task-edit' then
    select * into assignment from public."Tasks" where "TaskID"=p_input->>'taskId' and "Region"=region_name for update;
    if not found or not (actor->>'Role' in ('Director','Records','Administrator') or
      (actor->>'Role'='Unit Head' and taskflow_private.can_open(staff_id,assignment."TaskID") and
      (assignment."EmployeeID"=staff_id or exists (select from public."TaskHistory" h
       where h."TaskID"=assignment."TaskID" and h."ActorID"=staff_id and h."Action"='Dispatched'))))
      then raise exception 'Cannot edit this assignment.'; end if;
    payload := p_input->'updates';
    if not taskflow_private.owned_files(payload->>'FileLink',staff_id) then raise exception 'Invalid attachment.'; end if;
    if nullif(trim(payload->>'Title'),'') is null then raise exception 'Task title required.'; end if;
    update public."Tasks" set "Title"=payload->>'Title',"Instructions"=coalesce(payload->>'Instructions',''),
      "Priority"=payload->>'Priority',"Category"=payload->>'Category',"Deadline"=(payload->>'Deadline')::timestamptz,
      "FileLink"=coalesce(payload->>'FileLink',"FileLink") where "TaskID"=assignment."TaskID";
  when p_action in ('task-archive','task-delete') then
    if actor->>'Role' not in ('Director','Records','Administrator') then raise exception 'No archive access.'; end if;
    select array_agg(distinct value) into ids from jsonb_array_elements_text(p_input->'ids');
    if ids is null then raise exception 'Choose an assignment.'; end if;
    if p_action='task-archive' then
      update public."Tasks" set "Archived"=case when (p_input->>'archived')::boolean then 'TRUE' else 'FALSE' end
        where "TaskID"=any(ids) and "Region"=region_name;
    else
      delete from public."Notifications" where "TaskID" in (select "TaskID" from public."Tasks"
        where "TaskID"=any(ids) and "Region"=region_name and "Archived"='TRUE');
      delete from public."Tasks" where "TaskID"=any(ids) and "Region"=region_name and "Archived"='TRUE';
    end if;
    get diagnostics changed = row_count;
    if changed<>cardinality(ids) then raise exception 'Assignment unavailable. Refresh and try again.'; end if;
  when p_action='schedules' then
    select coalesce(jsonb_agg(p order by p."StartDate",p."StartTime",p."ID"),'[]') into answer
      from public."PresenceSchedules" p join public."Users" u on u."ID"=p."UserID"
      where u."Region"=region_name and p."Region"=region_name and u."AccountStatus"='Active';
    return answer;
  when p_action='calendar-list' then
    select coalesce(jsonb_agg(item order by id),'[]') into answer from taskflow_private.calendar_items
      where staff=staff_id;
    return answer;
  when p_action='calendar-save' then
    -- Deltas only. Saving a stale tab cannot replace other devices' lists.
    delete from taskflow_private.calendar_items where staff=staff_id and id in
      (select value from jsonb_array_elements_text(p_input->'remove'));
    for payload in select value from jsonb_array_elements(p_input->'cancel') loop
      if nullif(trim(payload#>>'{}'),'') is null then raise exception 'Missing schedule ID.'; end if;
      perform taskflow_private.session_action(p_token,'cancel-schedule',jsonb_build_object('scheduleId',payload));
    end loop;
    for payload in select value from jsonb_array_elements(p_input->'schedules') loop
      perform taskflow_private.session_action(p_token,'save-schedule',jsonb_build_object('schedule',payload));
    end loop;
    for payload in select value from jsonb_array_elements(p_input->'items') loop
      if payload->>'type' is distinct from 'normal' or nullif(trim(payload->>'title'),'') is null
        or (payload->>'date')::date is null or (payload->>'time')::time is null
        or length(payload::text)>65536 then raise exception 'Invalid calendar reminder.'; end if;
      insert into taskflow_private.calendar_items(staff,id,item) values (staff_id,payload->>'id',payload)
        on conflict(staff,id) do update set item=excluded.item;
    end loop;
  else raise exception 'Unsupported operation.';
  end case;
  return 'true'::jsonb;
end $$;


-- Applies to all profile writers, including previous clients. Store only a bounded JPEG.
create function taskflow_private.check_portrait() returns trigger language plpgsql set search_path='' as $$
declare raw bytea;
begin
  if nullif(new."ProfilePic",'') is null then return new; end if;
  if octet_length(new."ProfilePic")>131072 or left(new."ProfilePic",23)<>'data:image/jpeg;base64,'
    then raise exception 'Upload a resized JPEG portrait.'; end if;
  raw:=decode(substr(new."ProfilePic",24),'base64');
  if length(raw)<20 or substring(raw from 1 for 3)<>decode('ffd8ff','hex')
    or substring(raw from length(raw)-1 for 2)<>decode('ffd9','hex') then raise exception 'Invalid JPEG photo.'; end if;
  return new;
end $$;
revoke all on function taskflow_private.check_portrait from public,anon,authenticated;
create trigger check_portrait before update of "ProfilePic" on public."Users"
  for each row when (new."ProfilePic" is distinct from old."ProfilePic") execute function taskflow_private.check_portrait();
notify pgrst,'reload schema';
