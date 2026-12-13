# TaskFlow database and delivery

## Production 1.9

Apply only the incremental regional Administrator migration on top of 1.8. Provision the locked accounts with [the repeatable operation](operations/provision-administrators.sql) and use [the handoff procedure](operations/REGIONAL-ACCESS.md). Keep the code files private. New role and photo tests use [local fixtures](tests/administrator.sql) through `npm run test:upgrade`.

## Production 1.6

The live database has an independent migration history. The December 13 UTC
release applies only the five `20261213*_taskflow_*.sql` migrations in order
and records their versions in the migration ledger. Keep the reconstructed
baseline, staging SQL, seed data and pilot sender out of that project.
Run [the inventory](tests/release-compatibility.sql) and check that a request
without a staff session returns no workspace rows. See the [release notes](../CHANGELOG.md)
for withdrawal and recovery.

For scheduled delivery, deploy both functions with JWT verification enabled.
Set the production secrets as described in [Android setup](../taskflow-app/ANDROID.md).
The single row in `taskflow_private.sender_config` takes the live project's
public anon JWT and `production=true`. Run `select taskflow_private.wake_sender(true);`
and commit. This verifies FCM credentials without delivering a message.
Check the matching `net._http_response` for HTTP 200 and `validated=true`.
Set `taskflow.validation_id` to that request ID in the same session as
[enable-sender.sql](operations/enable-sender.sql) and run it within ten minutes.
Check `cron.job_run_details` for success. The ten-second poll calls the Edge
Function only when work is due. Maintenance runs every ten minutes.

## Local development

The [staging handoff](../STAGING.md) tracks the hosted test project used by
both web and Android. Keep the existing production backend and its staff IDs
at release. Do not apply the staging baseline, pilot policies or fixtures there.

Migrations and seed data for the **local** development stack. See
`../LOCAL_DEV_SETUP.md` for the full setup and the promotion path.

```bash
supabase start      # boot the local stack (needs Colima running)
supabase db reset   # rebuild local from every migration + seed.sql
```

## What `migrations/` is — and is not

These files are a **reconstruction** of production's schema, assembled from the
root-level `.sql` patches in dependency order. They are what builds your local
database.

They are **not** a verified copy of production. Production was built by hand in
the Supabase SQL editor over months, so the repo's files are the record of what
was *intended*, not proof of what is *there*. Two pieces of drift were already
found by reading application code against the schema — see
`20260101001500_reconcile_undocumented_prod_drift.sql`. There may be more.

**Do not treat this as the production baseline until it has been reconciled**
(Phase 3 of `LOCAL_DEV_SETUP.md`): run `supabase db pull` against the linked
production project, diff the generated schema against these migrations, and fold
any differences into the drift migration. Only then is `supabase db push` safe.

## Legacy baseline before the workspace migration

The following describes the old reconstruction. The workspace migration
adds restrictive policies and revokes legacy write paths. The new clients
use per-user sessions and verified operations.

The reconstructed policies give the shared `anon` role broad access so the SPA's
Personnel-ID login can use Supabase without a per-user Auth token. The browser's
publishable key is public, so those policies do not identify which person is
making a request. In this migration set, `anon` can read the user roster, read
and modify task/chat/notification data, and read files from the taskflow storage
bucket. The password-column grant in migration `001600` does not establish
per-user access for those requests. Several `SECURITY DEFINER` RPCs also trust
identity values supplied in the request, including `unsend_comment`,
announcement operations, and push-subscription writes/deletes.

This is confirmed in the repository's migrations; it does not establish which
policies currently exist in production. Keep local data fabricated. Before
using this policy model with real records or promoting it to production, move
Personnel-ID operations behind verified per-user authentication and replace the
broad `anon` policies with scoped policies.

## Order

Dependency order, not chronological. It matters:

| # | Migration | Why here |
|---|---|---|
| 000100 | `base_schema` | Tables, RLS, storage bucket, realtime publication |
| 000200 | `add_region_columns` | Must precede `security_lock_passwords`, which grants on `Region` |
| 000300 | `add_task_checkbox_columns` | `PriorityFlags`, `PurposeCheckboxes`, `ApprovalAction` — written by `createTask()` |
| 000400 | `google_auth_rls_policies` | `authenticated`-role policies |
| 000500 | `comments_google_auth_update_policy` | Fixes an omission in 000400; must follow it |
| 000600 | `storage_anon_policies` | Uploads for Personnel-ID (anon) logins |
| 000700 | `manual_mode_rls_policies` | Drops and recreates anon policies; must follow both policy migrations |
| 000800 | `director_rpcs` | Defines `_taskflow_verify_director_actor`, used by later RPCs |
| 000900–001200 | profile / status / chat-read / unsend RPCs | Independent of each other |
| 001300 | `fix_records_role` | Widens the Role CHECK **and** redefines `director_update_user_role` from 000800 — must follow it |
| 001400 | `push_subscriptions` | Standalone |
| 001500 | `reconcile_undocumented_prod_drift` | **Must precede 001600** — creates the signatory columns it grants on |
| 001600 | `security_lock_passwords` | Revokes `Password` from anon, adds `login_user()` |
| 001700 | `announcements` | Announcement and recipient records |
| 20261013 02:44 | `fix_chat_read_name_matching` | Uses exact HiddenBy name tokens to avoid overlapping-name false reads |
| 20261013 04:00 | `shared_presence_schedules` | Persists future travel/leave across accounts and adds verified owner write RPCs |
| 20261213 13:32 | `taskflow_android` | Shared sessions, alert queue and mobile release metadata. Requires a coordinated client upgrade |
| 20261213 18:23 | `taskflow_enrollment` | Registration, approval receipts, Google verification and password hashing |
| 20261213 18:49 | `taskflow_web_push` | Session-bound browser subscriptions and one-use server claims. Requires the matching browser client and API |
| 20261213 19:36 | `taskflow_workspace` | Staff access, role checks, private calendar, file ownership and legacy password upgrade |
| 20261213 19:43 | `taskflow_sender` | Dormant pg_cron and pg_net delivery functions, activated separately in production |

Use [the compatibility inventory](tests/release-compatibility.sql) on a sanitized
copy before preparing production changes. Reconcile legacy anonymous policies,
private attachment paths, existing password verification and staff email uniqueness.
The hosted pilot has additional policies and routines in [staging](staging/).
It uses separate migration history. Running only the base migrations does not
recreate the pilot.

## Local release rehearsal

From `taskflow-app`, run `npm run test:upgrade` using Node 24. This uses an
in-memory PGlite database with synthetic staff and minimal Auth and Storage
interfaces. It tests the reconstructed baseline, upgrade, pre-commit rollback,
duplicate email rejection, reapplication and both delivery suites. It reads
neither project credentials nor backups. Production drift, file access and
post-commit recovery still require a representative sanitized environment.

## Not migrations

Two root `.sql` files are deliberately excluded — they are data operations, not
schema:

- `create-director-account.sql` — replaced by `seed.sql`, with fabricated users
- `cleanup-demo-announcements.sql` — a one-off production cleanup

`optional-drop-signatory.sql` is also excluded: it has never been applied to
production, and adding it here would put local out of sync with live.

## Seed data

`seed.sql` is entirely fabricated — fake names, `@example.test` emails, the
password `localdev` for every account. **Never** load a production dump in its
place; it carries real personnel records and plain-text passwords.

It covers every role, all three task states, an overdue task, an archived task, a
Pending and a Deactivated account, and a second region for testing isolation.

One row does double duty as a regression test: `TEST-EMP-02` is seeded with a
full `Official Travel — … [GEO:…]` presence string. If the drift migration is
ever dropped, the base `Users_Status_check` constraint comes back and the seed
fails loudly instead of leaving you to discover it through a broken feature.

## Unverified

The Supabase CLI is available, but local Postgres did not respond on
`127.0.0.1:54322` during the current audit. This migration set has not been
validated with `supabase db reset`; expect that run to surface ordering or
syntax problems before relying on the local schema.
