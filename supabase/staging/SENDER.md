# Hosted Android sender for TaskFlow staging

As of 14 December 2026 the existing **taskflow-staging** project
(`xlznbtxjbnythugldcpc`) runs the Android sender. It uses the same alert
queue as the web client and APK. Keep the Mac fallback sender off during
normal operation. The Mac website still listens on its own loopback address.

## Operation

- [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) runs
  `taskflow-pilot-sender` every 10 seconds. Its [database function](20261213180352_pilot_hosted_sender.sql)
  returns immediately if there are no eligible jobs. A second job clears
  expired sessions, stops exhausted jobs and prunes old delivery and schedule
  history every ten minutes. Keep an eye on project usage during the pilot.
- With work due, [pg_net](https://supabase.com/docs/guides/functions/schedule-functions)
  calls [the Edge Function](../functions/taskflow-pilot-sender/index.ts). The
  function accepts only a single-use random proof issued by the database.
  It consumes the proof within one minute and ignores request bodies.
  The function uses its own authentication, so deploy this function with
  `verify_jwt = false`. Never remove the proof check.
- The dedicated staging identity is in [Supabase Vault](https://supabase.com/docs/guides/database/vault)
  as `taskflow_pilot_fcm`. The Edge Function uses the built-in database connection
  to read it. Only authorized administrators should have Vault access.
  Never paste a credential into source code, chat, a migration or a SQL log.
- The [FCM sender](../functions/taskflow-pilot-sender/fcm.mjs) requests
  the Firebase messaging scope and sends [HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api)
  payloads. It reuses the existing lease, session, device and unread checks.
  The phone receives generic text and a reference to resolve after sign-in.
  The pilot app's message about needing a sender can stay visible even when
  Supabase is processing the queue.
- A new empty staging project needs its own approved endpoint and Firebase
  configuration. The baseline excludes the hosted worker and cron schedules.
  Never replay the staging worker in production.

## Verify without sending a notification

Run the following in staging as an administrator. Save the request number,
then check the response in a **separate** transaction after a few seconds.
The first statement commits before pg_net starts the request.

```sql
select taskflow_private.wake_sender(true) as request_id;
```

```sql
-- Replace 123 with the returned request number.
select id, status_code, timed_out, content
from net._http_response where id = 123;
```

Expect HTTP 200 and `{"validated":true}`. This uses Firebase validation only.
A 401 indicates an invalid or expired job proof. A 503 identifies the failing
stage. Check the credential, project and network before retrying.
For routine checks use [verify-sender.sql](verify-sender.sql), which rolls back.
The following query reads schedule status without reading request headers.

```sql
select j.jobname, j.active, max(d.end_time) as latest_finish,
       count(*) filter (where d.status = 'failed') as failures_last_hour
from cron.job j left join cron.job_run_details d
  on j.jobid=d.jobid and d.start_time > now()-interval '1 hour'
where j.jobname in ('taskflow-pilot-sender','taskflow-pilot-maintenance')
group by j.jobname, j.active;
```

A successful cron invocation establishes that the database check ran.
Use **Director → Monitor → Phone tests** to verify individual sender outcomes
and record actual delivery. Test one phone at a time. Leave it signed in,
connected, and in the background. Send one assignment, then one chat through
the usual TaskFlow controls. Check each destination before proceeding.
Use only observations from the current controlled test. Test alerts, permission
denials, offline checks and simulated results do not count toward the normal
40-alert sample. The screen shows at most 80 recent events per account for
48 hours. Clearing an inbox item can remove its linked alert from the queue.
Record outcomes first. Results persist locally per Director browser profile.
Export the JSON before clearing site data. Start a new sample in a fresh
browser profile.

## Fallback and restoration

1. Disable the sender schedule in Supabase Cron or run the following statement.
   Leave maintenance active. Check that no jobs are still in progress.
   Allow existing requests and their two-minute leases to finish.

   ```sql
   select cron.alter_job(jobid, active := false)
   from cron.job where jobname = 'taskflow-pilot-sender';
   ```

2. Use the [local fallback procedure](../../FIREBASE_ANDROID_TUTORIAL.md#5c-connect-the-local-notification-sender).
   Keep that Terminal running only while the hosted sender is paused.
3. To rotate the dedicated credential, update the existing named secret in
   the staging Vault dashboard. Use the approved Firebase service account
   JSON for the same project. Validate the replacement before revoking the
   previous key. Keep the fallback credential in sync.
4. Stop the Mac sender with Control-C, run the validation check above,
   then re-enable the same job with `active := true` and verify a phone test.
   Avoid creating a second schedule.
