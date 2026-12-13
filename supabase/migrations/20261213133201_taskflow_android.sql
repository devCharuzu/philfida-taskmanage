-- Keep session hashes, FCM tokens and event mappings outside the Data API.
create schema if not exists taskflow_private;
revoke all on schema taskflow_private from public, anon, authenticated;
grant usage on schema taskflow_private to anon, authenticated, service_role;

-- The old Google self-update policy could also change approval and role.
-- Profile, availability and director changes already have dedicated RPCs.
revoke update,delete on public."Users" from anon,authenticated;
create policy "Google pending signup" on public."Users" for insert to authenticated
  with check ("ID" = (select auth.uid())::text and "AccountStatus" = 'Pending'
    and "Role" = 'Employee' and lower("Email") = lower((select auth.jwt())->>'email'));
-- Only verified task participants can produce new Android fan-out. Non-task
-- notices such as pending signup still follow the web registration flow.
create policy "Task and chat inserts use verified session" on public."Notifications"
  as restrictive for insert to anon,authenticated with check ("Type" not in ('task','chat'));
revoke update on public."Notifications" from anon,authenticated;
grant update("IsRead") on public."Notifications" to anon,authenticated;

create table taskflow_private.sessions (
  id uuid primary key default gen_random_uuid(),
  digest bytea unique not null,
  staff text not null references public."Users"("ID") on delete cascade,
  google_session uuid,
  expires timestamptz not null default (now() + interval '30 minutes')
);
create index sessions_staff on taskflow_private.sessions(staff);
create table taskflow_private.devices (
  installation uuid primary key,
  session_id uuid not null references taskflow_private.sessions on delete cascade,
  token text unique not null check (length(token) between 20 and 4096),
  tasks boolean not null,
  chats boolean not null,
  refreshed timestamptz not null default now()
);
create index devices_session on taskflow_private.devices(session_id);
create table taskflow_private.alerts (
  event uuid primary key default gen_random_uuid(),
  notification integer references public."Notifications"("ID") on delete cascade,
  recipient text not null references public."Users"("ID") on delete cascade,
  installation uuid not null,
  session_id uuid not null,
  kind text not null check (kind in ('task','chat','test')),
  created timestamptz not null default now(),
  due timestamptz default now(),
  attempts integer not null default 0,
  accepted timestamptz,
  unique(notification, installation)
);
create index alerts_due on taskflow_private.alerts(due) where due is not null;
alter table taskflow_private.sessions enable row level security;
alter table taskflow_private.devices enable row level security;
alter table taskflow_private.alerts enable row level security;
revoke all on all tables in schema taskflow_private from public, anon, authenticated;

insert into storage.buckets (id,name,public)
values ('taskflow-releases','taskflow-releases',false)
on conflict (id) do update set public = false;
create policy "Only backend may read or write releases" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'taskflow-releases') with check (bucket_id <> 'taskflow-releases');

create table public.android_releases (
  version_code integer primary key check (version_code > 0),
  version_name text not null,
  minimum_code integer not null check (minimum_code between 1 and version_code),
  bytes bigint not null check (bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  notes text not null,
  published boolean not null default false
);
alter table public.android_releases enable row level security;
revoke all on public.android_releases from public, anon, authenticated, service_role;
grant select, insert, update(published) on public.android_releases to service_role;

-- Do not accept an ID, role, email or region as proof of identity.
create function taskflow_private.login(p_id text, p_password text, p_region text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  staff_id text;
  result record;
  google_id uuid;
  secret text := gen_random_uuid()::text || gen_random_uuid()::text;
  revoke_id uuid;
begin
  if p_id is null then
    select s.id, u."ID" into google_id, staff_id
    from auth.sessions s join auth.users a on a.id = s.user_id
    join public."Users" u on lower(trim(u."Email")) = lower(trim(a.email))
    where s.id::text = auth.jwt()->>'session_id' and s.user_id = auth.uid()
      and a.email_confirmed_at is not null and a.email <> ''
      and lower(a.email) = lower(auth.jwt()->>'email')
      and auth.jwt()->'app_metadata'->>'provider' = 'google'
      and u."AccountStatus" = 'Active'
      and not exists (select 1 from public."Users" other where other."ID" <> u."ID"
          and lower(trim(other."Email")) = lower(trim(a.email)));
  elsif nullif(btrim(p_password),'') is not null then
    select * into result from public.login_user(p_id,p_password,p_region);
    if result.login_error is not null then
      return jsonb_build_object('error',result.login_error);
    end if;
    staff_id := result."ID";
  end if;
  if not exists(select 1 from public."Users" where "ID" = staff_id and "AccountStatus" = 'Active') then
    return '{"error":"invalid_credentials"}'::jsonb;
  end if;
  delete from taskflow_private.sessions where staff = staff_id and expires <= now();
  insert into taskflow_private.sessions(digest,staff,google_session)
    values (sha256(convert_to(secret,'UTF8')),staff_id,google_id) returning id into revoke_id;
  return jsonb_build_object('token',secret,'revoke',revoke_id);
end $$;

create function taskflow_private.valid_session(s taskflow_private.sessions)
returns boolean language sql stable set search_path = '' as $$
  select s.expires > now() and exists (
    select 1 from public."Users" u where u."ID" = s.staff and u."AccountStatus" = 'Active'
    and (s.google_session is null or exists (
      select from auth.sessions g join auth.users a on a.id = g.user_id
      where g.id = s.google_session and a.email_confirmed_at is not null
        and lower(trim(a.email)) = lower(trim(u."Email"))
    ))
  )
$$;

create function taskflow_private.can_open(staff_id text, task_id text)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public."Users" u join public."Tasks" t on t."Region" = u."Region"
    join public."Users" owner on owner."ID" = t."EmployeeID" and owner."Region" = t."Region"
    where u."ID" = staff_id and u."AccountStatus" = 'Active' and t."TaskID" = task_id
      and t."Archived" = 'FALSE' and (
        u."ID" = t."EmployeeID" or u."Role" in ('Director','Records')
        or (u."Role" = 'Unit Head' and coalesce(nullif(u."Unit",''),nullif(u."Office",''))
            in (owner."Unit",owner."Office"))
      )
  )
$$;

-- Revocation has a separate random capability. A queued offline logout cannot
-- read staff data, renew a login, or remove a newer enrollment.
create function taskflow_private.revoke_session(p_revoke uuid)
returns void language sql security definer set search_path = '' as $$
  delete from taskflow_private.sessions where id = p_revoke
$$;

create function taskflow_private.session_action(p_token text, p_action text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s taskflow_private.sessions;
  u public."Users";
  answer jsonb;
  device_id uuid;
begin
  select * into s from taskflow_private.sessions
    where digest = sha256(convert_to(p_token,'UTF8')) for update;
  if not found or not taskflow_private.valid_session(s) then
    raise exception 'Sign in again.' using errcode = '28000';
  end if;
  select * into strict u from public."Users" where "ID" = s.staff;
  if p_action = 'touch' then
    update taskflow_private.sessions set expires = now() + interval '30 minutes' where id = s.id;
  elsif p_action = 'profile' then
    return jsonb_build_object('ID',u."ID",'Name',u."Name",'Region',u."Region",'Role',u."Role",
      'Email',u."Email",'Unit',u."Unit",'Office',u."Office",'Status',u."Status",
      'AccountStatus',u."AccountStatus",'Designation',u."Designation",'ProfilePic',u."ProfilePic",
      'authMethod',case when s.google_session is null then 'manual' else 'google' end);
  elsif p_action = 'notify' then
    if p_input->>'Type' not in ('task','chat') or not exists (
      select from public."Tasks" t where t."TaskID" = p_input->>'TaskID'
        and t."EmployeeID" in (s.staff,p_input->>'UserID')
        and taskflow_private.can_open(s.staff,t."TaskID")
        and taskflow_private.can_open(p_input->>'UserID',t."TaskID")
    ) then raise exception 'Task unavailable' using errcode = '42501'; end if;
    insert into public."Notifications"("UserID","Message","Type","TaskID")
      values (p_input->>'UserID',p_input->>'Message',p_input->>'Type',p_input->>'TaskID')
      returning jsonb_build_object('ID',"ID") into answer;
    return answer;
  elsif p_action = 'resolve' then
    select jsonb_build_object('taskId',n."TaskID",'kind',a.kind,'id',n."ID") into answer
      from taskflow_private.alerts a join public."Notifications" n on n."ID" = a.notification
      where a.event = (p_input->>'event')::uuid and a.recipient = s.staff and n."UserID" = s.staff
        and n."Type" = a.kind and taskflow_private.can_open(s.staff,n."TaskID");
    return answer;
  elsif p_action = 'revoke-all' then
    delete from taskflow_private.devices d using taskflow_private.sessions other
      where d.session_id = other.id and other.staff = s.staff;
    delete from taskflow_private.sessions where staff = s.staff and id <> s.id;
  elsif p_action in ('register','disable','test') then
    device_id := (p_input->>'installation')::uuid;
    if p_action = 'register' then
      -- Discard a previous binding on account switch or FCM token rotation.
      delete from taskflow_private.devices where token = p_input->>'token' and installation <> device_id;
      insert into taskflow_private.devices(installation,session_id,token,tasks,chats)
      values (device_id,s.id,p_input->>'token',(p_input->>'tasks')::boolean,(p_input->>'chats')::boolean)
      on conflict (installation) do update set session_id = s.id, token = excluded.token,
        tasks = excluded.tasks, chats = excluded.chats, refreshed = now();
    elsif p_action = 'disable' then
      delete from taskflow_private.devices where installation = device_id and session_id = s.id;
    elsif exists(select 1 from taskflow_private.devices where installation = device_id and session_id = s.id)
      and not exists(select 1 from taskflow_private.alerts where installation = device_id
        and kind = 'test' and created > now() - interval '30 seconds') then
      insert into taskflow_private.alerts(installation,recipient,session_id,kind) values (device_id,s.staff,s.id,'test');
    else
      raise exception 'Enable alerts and wait 30 seconds between tests.';
    end if;
  else
    -- Keep the legacy routines' validation and schedule normalization in one
    -- place. Google callers must also present their matching Supabase JWT.
    if s.google_session is not null and s.google_session::text is distinct from (auth.jwt()->>'session_id') then
      raise exception 'Sign in again.' using errcode = '28000';
    end if;
    case p_action
      when 'schedules' then
        select coalesce(jsonb_agg(rowdata),'[]'::jsonb) into answer
          from public.user_get_presence_schedules(s.staff,u."Password") rowdata;
        return answer;
      when 'save-schedule' then perform public.user_save_presence_schedule(s.staff,u."Password",p_input->'schedule');
      when 'cancel-schedule' then perform public.user_cancel_presence_schedule(s.staff,u."Password",p_input->>'scheduleId');
      when 'status' then perform public.user_update_status(s.staff,u."Password",p_input->>'status');
      when 'edit' then
        if u."Role" <> 'Director' and p_input->>'unit' is not null and
           p_input->>'unit' is distinct from coalesce(nullif(u."Unit",''),u."Office") then
          raise exception 'Only a director can change units';
        end if;
        if s.google_session is not null and (p_input->>'password' is not null or
          lower(p_input->>'email') <> lower(u."Email")) then raise exception 'Managed by Google'; end if;
        perform public.user_update_own_profile(s.staff,u."Password",p_input->>'name',p_input->>'designation',
          p_input->>'email',case when u."Role" = 'Director' then p_input->>'unit' end,
          p_input->>'password',p_input->>'profilePic');
      else raise exception 'Unknown operation';
    end case;
  end if;
  return 'true'::jsonb;
end $$;

create function public.taskflow_login(p_id text, p_password text, p_region text)
returns jsonb language sql security invoker set search_path = '' as $$
  select taskflow_private.login(p_id,p_password,p_region)
$$;
create function public.taskflow_session(p_token text, p_action text, p_input jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select taskflow_private.session_action(p_token,p_action,p_input)
$$;
create function public.taskflow_revoke(p_revoke uuid)
returns void language sql security invoker set search_path = '' as $$
  select taskflow_private.revoke_session(p_revoke)
$$;

create function taskflow_private.invalidate_staff()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new."AccountStatus" is distinct from 'Active' or new."Password" is distinct from old."Password"
    or new."Role" is distinct from old."Role" or new."Region" is distinct from old."Region"
    or new."Email" is distinct from old."Email" then
    delete from taskflow_private.sessions where staff = new."ID";
  end if;
  return new;
end $$;
create trigger taskflow_invalidate after update on public."Users"
  for each row execute function taskflow_private.invalidate_staff();

-- Enqueue in the notification's own transaction. Browsers keep their web sender.
create function taskflow_private.enqueue()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new."Type" in ('task','chat') and taskflow_private.can_open(new."UserID",new."TaskID") then
    insert into taskflow_private.alerts(notification,recipient,installation,session_id,kind)
    select new."ID",s.staff,d.installation,s.id,new."Type"
      from taskflow_private.sessions s join taskflow_private.devices d on d.session_id = s.id
      where s.staff = new."UserID" and taskflow_private.valid_session(s)
        and case new."Type" when 'task' then d.tasks else d.chats end
      on conflict do nothing;
  end if;
  return new;
end $$;
create trigger taskflow_alert after insert on public."Notifications"
  for each row execute function taskflow_private.enqueue();

-- A lease allows safe concurrent workers and recovery after process loss.
create function taskflow_private.claim()
returns table(event uuid, attempt integer) language plpgsql security definer set search_path = '' as $$
begin
  delete from taskflow_private.alerts a where a.created < now() - interval '7 days';
  delete from taskflow_private.sessions s where s.expires <= now();
  return query
    with batch as (
      select a.event from taskflow_private.alerts a
      where a.due <= now() and a.attempts < 5 and a.created > now() - interval '1 hour'
      order by a.due limit 40 for update skip locked
    ) update taskflow_private.alerts a set due = now() + interval '2 minutes', attempts = attempts + 1
      from batch where a.event = batch.event returning a.event,a.attempts;
end $$;

create function taskflow_private.delivery(p_event uuid, p_attempt integer, p_result text, p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job taskflow_private.alerts;
  current_token text;
begin
  select * into job from taskflow_private.alerts where event = p_event and attempts = p_attempt
    and due is not null for update;
  if not found then return null; end if;
  if p_result = 'check' then
    select d.token into current_token from taskflow_private.devices d
      join taskflow_private.sessions s on s.id = d.session_id
      where d.installation = job.installation and s.id = job.session_id
        and s.staff = job.recipient and taskflow_private.valid_session(s)
        and (job.kind = 'test' or (
          case job.kind when 'chat' then d.chats else d.tasks end
          and exists (select from public."Notifications" n where n."ID" = job.notification
            and n."UserID" = s.staff and n."Type" = job.kind and n."IsRead" = 'FALSE'
            and taskflow_private.can_open(s.staff,n."TaskID"))
        ));
    if current_token is not null then
      return jsonb_build_object('token',current_token,'kind',job.kind);
    end if;
  elsif p_result = 'invalid' then
    delete from taskflow_private.devices where installation = job.installation
      and session_id = job.session_id and token = p_token;
  end if;
  update taskflow_private.alerts set
    due = case when p_result = 'retry' and attempts < 5 then now() + interval '15 seconds' * (2 ^ attempts) end,
    accepted = case when p_result = 'accepted' then now() end
    where event = p_event;
  return null;
end $$;
create function public.taskflow_claim()
returns table(event uuid, attempt integer) language sql security invoker set search_path = '' as $$
  select * from taskflow_private.claim()
$$;
create function public.taskflow_delivery(p_event uuid, p_attempt integer, p_result text, p_token text default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select taskflow_private.delivery(p_event,p_attempt,p_result,p_token)
$$;

revoke execute on all functions in schema taskflow_private from public,anon,authenticated;
revoke execute on function public.taskflow_login,public.taskflow_revoke,public.taskflow_session,
  public.taskflow_claim,public.taskflow_delivery from public,anon,authenticated;
grant execute on function public.taskflow_login,public.taskflow_revoke,public.taskflow_session,
  taskflow_private.login,taskflow_private.revoke_session,taskflow_private.session_action to anon,authenticated;
grant execute on function public.taskflow_session,taskflow_private.session_action,
  public.taskflow_claim,public.taskflow_delivery,taskflow_private.claim,taskflow_private.delivery to service_role;
notify pgrst, 'reload schema';
