-- Production sender only. Other environments, including local Postgres, must
-- never enqueue work to production. A separate operations step enables cron.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Each request receives a one-use, short-lived proof. No static credential
-- appears in pg_net requests, cron definitions or application responses.
create table taskflow_private.sender_requests (
  proof bytea primary key,
  mode text not null check (mode in ('validate','run')),
  created timestamptz not null default now()
);
alter table taskflow_private.sender_requests enable row level security;
revoke all on taskflow_private.sender_requests from public, anon, authenticated, service_role;

create table taskflow_private.sender_config (production boolean primary key check (production), gateway_jwt text not null);
alter table taskflow_private.sender_config enable row level security;
revoke all on taskflow_private.sender_config from public, anon, authenticated, service_role;

create function taskflow_private.wake_sender(validate_only boolean default false)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  proof_text text;
  request_id bigint;
begin
  if not exists (select from taskflow_private.sender_config where production) then
    raise exception 'Sender disabled'; end if;
  delete from taskflow_private.sender_requests where created < now() - interval '60 seconds';
  if not validate_only then
    if not exists (select from taskflow_private.alerts
      where due <= now() and attempts < 5 and created > now() - interval '1 hour') then
      return null;
    end if;
    if exists (select from taskflow_private.sender_requests where mode = 'run'
        and created > now() - interval '20 seconds') then return null; end if;
  end if;
  proof_text := encode(extensions.gen_random_bytes(32),'hex');
  insert into taskflow_private.sender_requests(proof,mode)
    values (sha256(convert_to(proof_text,'UTF8')),case when validate_only then 'validate' else 'run' end);
  select net.http_post(
    url := 'https://uyykiioakukzcmjxglyn.supabase.co/functions/v1/taskflow-sender',
    headers := jsonb_build_object('Content-Type','application/json','x-taskflow-job',proof_text,
      'Authorization','Bearer ' || (select gateway_jwt from taskflow_private.sender_config where production)),
    body := '{}'::jsonb, timeout_milliseconds := 50000
  ) into request_id;
  return request_id;
end $$;
revoke all on function taskflow_private.wake_sender(boolean) from public, anon, authenticated, service_role;

-- When idle, the Edge Function is never invoked. Perform the same expiry
-- cleanup as the local polling sender without opening a network connection.
create function taskflow_private.prune_sender()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from taskflow_private.sessions where expires <= now();
  delete from taskflow_private.alerts where created < now() - interval '7 days';
  update taskflow_private.alerts set due = null where due is not null and due <= now()
    and (attempts >= 5 or created <= now() - interval '1 hour');
end $$;
revoke all on function taskflow_private.prune_sender() from public, anon, authenticated, service_role;
