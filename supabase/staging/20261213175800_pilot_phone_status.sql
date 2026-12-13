-- Read-only diagnostics for the fictional staff pilot, never for a live project.
do $$
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null then
    raise exception 'Expected the isolated manual-login pilot';
  end if;
end $$;

create function taskflow_private.pilot_phone_status(p_token text, p_staff text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  director_region text;
  channels jsonb;
  recent jsonb;
begin
  select u."Region" into director_region
    from taskflow_private.sessions s join public."Users" u on u."ID" = s.staff
    where s.digest = sha256(convert_to(p_token, 'UTF8')) and s.google_session is null
      and u."Role" = 'Director' and taskflow_private.valid_session(s);
  if director_region is null or not exists (
    select from public."Users" t where t."ID" = p_staff and t."Region" = director_region
      and t."AccountStatus" = 'Active'
  ) then raise exception 'Phone test unavailable' using errcode='42501'; end if;

  select jsonb_build_object('active', count(*), 'tasks', count(*) filter (where d.tasks),
    'chats', count(*) filter (where d.chats)) into channels
    from taskflow_private.devices d join taskflow_private.sessions s on s.id=d.session_id
    where s.staff=p_staff and taskflow_private.valid_session(s);

  -- A one-way reference lets the browser match a saved observation to one alert.
  -- Neither the route event nor an installation or notification ID leaves the server.
  select coalesce(jsonb_agg(jsonb_build_object(
    'ref', left(encode(sha256(uuid_send(a.event)), 'hex'), 24),
    'kind', a.kind, 'created', a.created, 'accepted', a.accepted,
    'attempts', a.attempts,
    'state', case when a.accepted is not null then 'accepted'
                  when a.due is null or a.created <= now()-interval '1 hour'
                    or (a.attempts >= 5 and a.due <= now()) then 'stopped'
                  else 'pending' end
  ) order by a.created desc, a.event), '[]'::jsonb) into recent from (
    select event, kind, created, accepted, due, attempts
      from taskflow_private.alerts where recipient=p_staff and created >= now()-interval '48 hours'
      order by created desc, event limit 80
  ) a;
  return jsonb_build_object('channels', channels, 'recent', recent);
end $$;

create function public.taskflow_pilot_phone_status(p_token text, p_staff text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select taskflow_private.pilot_phone_status(p_token, p_staff)
$$;
revoke execute on function public.taskflow_pilot_phone_status(text,text),
  taskflow_private.pilot_phone_status(text,text) from public,anon,authenticated;
grant execute on function public.taskflow_pilot_phone_status(text,text),
  taskflow_private.pilot_phone_status(text,text) to anon;
notify pgrst, 'reload schema';
