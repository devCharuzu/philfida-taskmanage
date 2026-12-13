-- Shared web / Android account contract. Rehearse on a sanitized database before release.
-- Keep the established employee ID, approval state, assignments and role for returning users.
-- Stop on ambiguous data instead of silently joining a Google identity to the wrong person.
create unique index taskflow_staff_email on public."Users" (lower(btrim("Email")))
  where nullif(btrim("Email"),'') is not null;

-- Preserve the old verifier for untouched staff. Never accept the stored hash as a password.
create function taskflow_private.password_matches(stored text, supplied text)
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce(nullif(btrim(supplied),'') is not null and case
    when stored like '$2a$%' then octet_length(supplied)<=72 and extensions.crypt(supplied,stored)=stored
    else stored=supplied end, false)
$$;
create function taskflow_private.password_hash(pass text)
returns text language plpgsql security invoker set search_path='' as $$
begin
  if pass is null or length(btrim(pass))<8 or btrim(pass)<>pass or octet_length(pass)>72 then
    raise exception 'Choose a password with at least 8 characters and at most 72 bytes, without surrounding spaces.' using errcode='22023';
  end if;
  return extensions.crypt(pass,extensions.gen_salt('bf',10));
end $$;
create function taskflow_private.hash_updated_password()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  new."Password" := taskflow_private.password_hash(new."Password");
  return new;
end $$;
create trigger taskflow_change_password before update of "Password" on public."Users"
  for each row when (new."Password" is distinct from old."Password")
  execute function taskflow_private.hash_updated_password();
revoke all on function taskflow_private.password_matches, taskflow_private.password_hash,
  taskflow_private.hash_updated_password from public,anon,authenticated;

-- Return only a short-lived approval capability to the submitting client. An ID or email
-- alone never authorizes a status lookup or workspace access.
create table taskflow_private.approval_receipts (
  staff text primary key references public."Users"("ID") on delete cascade,
  digest bytea unique not null,
  expires timestamptz not null default now()+interval '30 minutes'
);
alter table taskflow_private.approval_receipts enable row level security;
revoke all on taskflow_private.approval_receipts from public,anon,authenticated;

create function taskflow_private.request_account(staff_id text, full_name text, email_address text,
  region_name text, password_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  receipt text := gen_random_uuid()::text;
begin
  if staff_id is null or staff_id !~ '^[A-Za-z0-9_-]{1,64}$'
    or full_name is null or length(full_name) not between 1 and 120 or full_name ~ '[[:cntrl:]]'
    or (email_address is not null and (length(email_address)>254 or email_address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'))
    then return '{"error":"invalid_details"}'; end if;
  if not exists(select from public."Users" where "Role"='Director' and "AccountStatus"='Active'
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
    from public."Users" where "Region"=region_name and "Role"='Director' and "AccountStatus"='Active';
  return jsonb_build_object('error','pending','isNew',true,'receipt',receipt);
end $$;
revoke all on function taskflow_private.request_account from public,anon,authenticated;

create function taskflow_private.register_staff(p_id text,p_name text,p_email text,p_region text,p_password text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return taskflow_private.request_account(btrim(p_id),btrim(p_name),nullif(lower(btrim(p_email)),''),
    p_region,taskflow_private.password_hash(p_password));
end $$;
create function public.taskflow_register(p_id text,p_name text,p_email text,p_region text,p_password text)
returns jsonb language sql security invoker set search_path='' as $$
  select taskflow_private.register_staff(p_id,p_name,p_email,p_region,p_password)
$$;
create function taskflow_private.approved(p_receipt text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from taskflow_private.approval_receipts r join public."Users" u on u."ID"=r.staff
    where r.digest=sha256(convert_to(p_receipt,'UTF8')) and r.expires>now() and u."AccountStatus"='Active')
$$;
create function public.taskflow_approved(p_receipt text)
returns boolean language sql stable security invoker set search_path='' as $$
  select taskflow_private.approved(p_receipt)
$$;
revoke all on function public.taskflow_register,taskflow_private.register_staff,
  public.taskflow_approved,taskflow_private.approved from public,anon,authenticated;
grant execute on function public.taskflow_register,taskflow_private.register_staff,
  public.taskflow_approved,taskflow_private.approved to anon,authenticated;

-- Match the signed JWT to a live Supabase Auth session and the provider's verified email.
-- Never authorize using a name, email, role or employee ID submitted by the OAuth client.
create function taskflow_private.google_email()
returns text language sql stable security invoker set search_path='' as $$
  select lower(btrim(a.email)) from auth.sessions s
  join auth.users a on a.id=s.user_id
  join auth.identities i on i.user_id=a.id and i.provider='google'
  where s.id::text=auth.jwt()->>'session_id' and s.user_id=auth.uid()
    and (s.not_after is null or s.not_after>now()) and a.deleted_at is null
    and (a.banned_until is null or a.banned_until<=now())
    and a.email_confirmed_at is not null and nullif(btrim(a.email),'') is not null
    and lower(a.email)=lower(auth.jwt()->>'email')
    and lower(i.identity_data->>'email')=lower(a.email) and i.identity_data->>'email_verified'='true'
    and auth.jwt()->'app_metadata'->>'provider'='google'
    and auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
$$;
revoke all on function taskflow_private.google_email from public,anon,authenticated;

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
-- Retain the pre-Android website's login signature and response during rehearsal.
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
  SELECT * INTO rec FROM public."Users" u WHERE u."ID" = btrim(p_id);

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

create or replace function public._taskflow_verify_director_actor(p_director_id text,p_director_password text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public."Users" u where u."ID"=p_director_id and u."Role"='Director'
    and u."AccountStatus"='Active' and (
      taskflow_private.password_matches(u."Password",p_director_password)
      or lower(btrim(u."Email"))=taskflow_private.google_email()
    )) then raise exception 'Director authorization failed'; end if;
end $$;
notify pgrst, 'reload schema';
