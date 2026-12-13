-- Production only. Set taskflow.validation_id in this session to the request
-- returned by wake_sender(true) after configuring the public gateway JWT.
-- Check the exact response before allowing the scheduler to deliver alerts.
begin;
do $$
declare
  request_id bigint := current_setting('taskflow.validation_id')::bigint;
begin
  if not exists (select from taskflow_private.sender_config where production)
    or not exists (
      select from net._http_response where id = request_id and status_code = 200
        and created > now() - interval '10 minutes' and content::jsonb = '{"validated":true}'::jsonb
    ) then raise exception 'Validate production messaging before enabling delivery'; end if;
end $$;
select cron.schedule('taskflow-sender', '10 seconds', 'select taskflow_private.wake_sender()');
select cron.schedule('taskflow-maintenance', '*/10 * * * *', $job$
  select taskflow_private.prune_sender();
  delete from cron.job_run_details where end_time < now() - interval '7 days'
    and jobid in (select jobid from cron.job where jobname in ('taskflow-sender','taskflow-maintenance'));
$job$);
commit;
