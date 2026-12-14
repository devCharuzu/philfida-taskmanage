# Workspace load and retry tests

Run from `taskflow-app` with a local PostgreSQL 17 installation that includes
`pgcrypto`, `initdb` and `pg_ctl`. Use an unprivileged account. The test creates a
temporary cluster with a private Unix socket, no TCP listener and 60 connections.
It reconstructs the schema with the same Auth and Storage stubs as `qa/upgrade.mjs`.
It never reads a production backup. The sender is disabled.

```sh
npm test
npm run test:upgrade
npm run build
npm install --prefix .cache/concurrency --no-save --ignore-scripts --no-audit --no-fund pg@8.16.3
TASKFLOW_PG_BIN="$(pg_config --bindir)" node qa/load.mjs --release-offline
```

The last option adds a Playwright run using the local Chrome installation and
built web app plus the signed 1.9.3 APK assets. First extract the APK's
`assets/public/` directory under `.cache/check-1.9.3/`. All HTTP requests are intercepted. The workspace and submission
requests go to the temporary database through the test driver. Omit
`--release-offline` for database checks only. Pass `--baseline` to reproduce the
old capped read and its expected failure before migration 20261214064825.

## Results on 14 December 2026

A local PostgreSQL 17.12 run used 50 synthetic staff, 1,500 tasks, 1,500
history entries and 3,000 comments. Each burst used 50 independent connections.

| Operation | Successful requests | 95th percentile |
| --- | ---: | ---: |
| Simultaneous manual sign-ins | 50/50 | 503 ms |
| Full workspace | 50/50 | 146 ms |
| Unchanged workspace | 50/50 | 114 ms |
| Ten more consecutive refresh bursts | 500/500 | 91–110 ms per burst |
| 47 task acceptances and 3 workspace reads | 50/50 | 99 ms |
| Complete one task from separate sessions | 50/50 | 30 ms |
| Stale Accept after completion | 50/50 | 25 ms |
| Same chat request retried | 50/50 | 51 ms |

The Director received all 1,500 tasks and 3,000 comments. The former 1,000-row
limit truncated both. The first 50 results totaled 16,000,454 bytes of JSON.
Unchanged results totaled 3,950 bytes. The server still builds and hashes each
authorized workspace. Repeat the test as the dataset grows.

The contested task had three history entries, one message and four inbox
notifications, including the initial dispatch. On each of the web and Android bundles Chrome also exercised 20 sign-in
clicks, 40 clicks across two slow tasks and 20 Send clicks. Losing the reply
after saving the message and retrying left one message.

These timings measure local database calls and result decoding. Hosted
connection pooling, HTTP latency, third-party sign-in, file transfers, phone
delivery and production hardware can affect real performance. The test checks
a short burst of concurrent work. It does not establish a sustained capacity limit.

## Production verification

Both migration checksums matched the SQL recorded in Supabase. The rollback
suite checked regional access, duplicate submissions, stale status, inbox and
history counts. Both REST endpoints rejected requests without a staff session.

After migration `20261214065817`, Supabase Advisor still reported
`auth_rls_initplan` on `own_submissions`. Production `EXPLAIN` under the
`anon` role showed an index scan on `submissions_pkey`, using InitPlan 1
for the session digest and InitPlan 2 for the staff check. Both expressions
are evaluated once per statement. To recheck the lookup, run the following.

```sql
begin;
set local role anon;
explain (costs off)
select fingerprint from taskflow_private.submissions
where request_id = '11111111-1111-1111-1111-111111111111'::uuid;
rollback;
```
