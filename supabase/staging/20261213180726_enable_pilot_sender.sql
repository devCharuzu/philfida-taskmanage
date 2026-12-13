-- Apply only after a successful wake_sender(true) on taskflow-staging.
do $$
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null
    or to_regprocedure('taskflow_private.wake_sender(boolean)') is null
    or not exists (select from vault.secrets where name='taskflow_pilot_fcm') then
    raise exception 'Check the pilot sender configuration';
  end if;
  if exists (select from cron.job where jobname in ('taskflow-pilot-sender','taskflow-pilot-maintenance')) then
    raise exception 'Pilot schedules already exist';
  end if;
end $$;

select cron.schedule('taskflow-pilot-sender','10 seconds',
  'select taskflow_private.wake_sender()');

select cron.schedule('taskflow-pilot-maintenance','*/10 * * * *',$job$
  select taskflow_private.prune_pilot_sender();
  delete from cron.job_run_details where end_time < now() - interval '7 days'
    and jobid in (select jobid from cron.job where jobname in
      ('taskflow-pilot-sender','taskflow-pilot-maintenance'));
$job$);
