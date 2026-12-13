-- Coordinated upgrade with /api/push-send. Existing endpoints stay dormant until
-- a signed-in browser refreshes its registration. Only the worker can read keys.
alter table public."PushSubscriptions" add column "SessionID" uuid
  references taskflow_private.sessions(id) on delete cascade;
create index taskflow_web_sessions on public."PushSubscriptions"("SessionID");
revoke all on public."PushSubscriptions" from public, anon, authenticated;
revoke execute on function public.save_push_subscription, public.delete_push_subscription
  from public, anon, authenticated;
grant select,delete on public."PushSubscriptions" to service_role;

create function taskflow_private.web_subscription(p_token text, p_endpoint text, p_keys jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  s taskflow_private.sessions;
begin
  select * into s from taskflow_private.sessions
    where digest=sha256(convert_to(p_token,'UTF8')) for update;
  if not found or not taskflow_private.valid_session(s)
    or (s.google_session is null and auth.uid() is not null)
    or (s.google_session is not null and (s.google_session::text is distinct from (auth.jwt()->>'session_id')
      or not exists(select from public."Users" u where u."ID"=s.staff
        and lower(btrim(u."Email"))=taskflow_private.google_email())))
    then raise exception 'Sign in again.' using errcode='28000'; end if;
  if p_keys is null then
    delete from public."PushSubscriptions" where "Endpoint"=p_endpoint and "SessionID"=s.id;
    return;
  end if;
  if p_endpoint is null or length(p_endpoint)>4096 or p_endpoint !~ '^https://[^/ ]+/.+'
    or coalesce(p_keys->>'p256dh','') !~ '^[a-zA-Z0-9_-]{87}$'
    or coalesce(p_keys->>'auth','') !~ '^[a-zA-Z0-9_-]{22}$'
    then raise exception 'Invalid browser subscription' using errcode='22023'; end if;
  insert into public."PushSubscriptions" ("Endpoint","UserID","P256dh","Auth","SessionID")
    values(p_endpoint,s.staff,p_keys->>'p256dh',p_keys->>'auth',s.id)
    on conflict ("Endpoint") do update set "UserID"=excluded."UserID","SessionID"=excluded."SessionID",
      "P256dh"=excluded."P256dh","Auth"=excluded."Auth","LastSeenAt"=now(),"UserAgent"='';
end $$;
create function public.taskflow_web_subscription(p_token text, p_endpoint text, p_keys jsonb)
returns void language sql security invoker set search_path='' as $$
  select taskflow_private.web_subscription(p_token,p_endpoint,p_keys)
$$;
revoke all on function public.taskflow_web_subscription,taskflow_private.web_subscription from public,anon,authenticated;
grant execute on function public.taskflow_web_subscription,taskflow_private.web_subscription to anon,authenticated;

-- Claim each notification once, even if two devices request delivery at once.
-- No message text, names or task metadata go to the sender.
create table taskflow_private.web_claims (
  notification integer primary key references public."Notifications"("ID") on delete cascade
);
alter table taskflow_private.web_claims enable row level security;
revoke all on taskflow_private.web_claims from public,anon,authenticated;
create function taskflow_private.web_claim(p_token text,p_id integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  recipient text;
  kind text;
  subscriptions jsonb;
begin
  select n."UserID",n."Type" into recipient,kind
  from public."Notifications" n join public."Users" r on r."ID"=n."UserID"
  join taskflow_private.sessions s on s.digest=sha256(convert_to(p_token,'UTF8'))
  join public."Users" actor on actor."ID"=s.staff
  where n."ID"=p_id and n."IsRead"='FALSE' and n."CreatedAt" between now()-interval '5 minutes' and now()
    and taskflow_private.valid_session(s) and r."AccountStatus"='Active' and actor."Region"=r."Region"
    and ((n."Type" in ('task','chat') and taskflow_private.can_open(s.staff,n."TaskID")
          and taskflow_private.can_open(r."ID",n."TaskID")
          and exists(select from public."Tasks" t where t."TaskID"=n."TaskID" and t."EmployeeID" in (s.staff,r."ID")))
      or (n."Type"='info' and n."TaskID" is null and actor."Role"='Director'));
  if not found then return null; end if;
  insert into taskflow_private.web_claims(notification) values(p_id) on conflict do nothing;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint',p."Endpoint",'p256dh',p."P256dh",'auth',p."Auth")),'[]')
    into subscriptions from public."PushSubscriptions" p
    join taskflow_private.sessions s on s.id=p."SessionID" and s.staff=p."UserID"
    where p."UserID"=recipient and taskflow_private.valid_session(s);
  return jsonb_build_object('kind',kind,'subscriptions',subscriptions);
end $$;
create function public.taskflow_web_claim(p_token text,p_id integer)
returns jsonb language sql security invoker set search_path='' as $$
  select taskflow_private.web_claim(p_token,p_id)
$$;
revoke all on function public.taskflow_web_claim,taskflow_private.web_claim from public,anon,authenticated;
grant execute on function public.taskflow_web_claim,taskflow_private.web_claim to service_role;
notify pgrst,'reload schema';
