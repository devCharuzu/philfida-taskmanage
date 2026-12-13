# TaskFlow staging handoff

**Release update, 14 December 2026.** See the [1.6 release notes](CHANGELOG.md)
and [staff download](https://caraga-tms.vercel.app/android). The checklists and
deployment status below describe the earlier 1.5 pilot. Keep its test accounts,
files, SQL, tokens and debug builds isolated. The production app installs separately.
Real-device delivery, the timed sample and battery checks are still outstanding.

**14 December 2026 · Asia/Manila · Android 1.5-staging (build 6) · Web pilot**

## Pilot checkpoint · Google sign-in and Android update

[Caraga TMS](https://caraga-tms.vercel.app/) remains the main TaskFlow website.
Both clients build from `taskflow-app/src`. At release, the website and Android
app must use the existing production Supabase project, employee IDs, roles,
approvals, tasks, conversations, calendars and files. The pilot is temporary.
Promote reviewed code and incremental migrations only. Keep pilot accounts,
sessions, uploads, credentials, test diagnostics and staging SQL out of production.
The merge waits for the release checks below and a release review.

GitHub main and the last verified production web deployment remain at
`635da29`. This development work is uncommitted on `codex/taskflow-interface`.
No production deployment or database change was made.

**Physical phone result, 14 December.** Google sign-in passed on Android.
The tester confirmed access and staging recorded a Google sign-in from Android
with a matching TaskFlow session. The installed build and update path remain
unverified. See [phone evidence](#latest-physical-phone-evidence).

### Verified on 1.5

- Google is enabled on `taskflow-staging`. Web and Android share one test
  OAuth client and the staging Supabase callback. Both exact return addresses
  are configured. On 14 December, `npm run test:staging-google` confirmed
  the two authorization redirects and a simulated cancellation for each on
  the hosted service. This check uses no account and never follows the
  redirect to Google. It does not test a successful token exchange.
- The Director can record 16 physical checks in **Monitor → Phone tests → Device
  checks**. The export includes results alongside the observed task and chat
  alerts. A failed or pending device check keeps the combined result open.
  Simulated observations were confined to temporary Chrome contexts.
- All four roles passed the Chrome walkthrough on staging. The test covered
  dispatch, edits, acceptance, completion, chat, announcements, sign-out,
  phone checks and report export. Test accounts and enrollment notices were removed.
- Browser registrations now follow staff sessions. Only the server can claim
  delivery. It checks the account and notification, suppresses repeat claims
  and sends generic text. Chrome handled simulated pushes with all TaskFlow tabs
  closed. The local pilot has no VAPID sender. Real closed-browser delivery remains open.
- The protected download page passed simulated signed-in, unpublished,
  changed, revoked and successful download tests. The publisher verifies the
  private bucket and reads the uploaded APK back before showing a release.
  No APK was uploaded. The signed staging APK passed offline checks against
  both 1.3 and 1.4. The package, certificate, higher version, callback and
  bundled backend were verified. No phone was connected for an installation.
- The in-memory database rehearsal ran the 19 historical migrations without
  their stock account, then the three shared upgrades. All 25 compatibility
  checks passed. The old login, staff ID, task, chat and file path survived
  pre-commit rollback. A conflicting email stopped the upgrade as intended.
  This uses synthetic records and minimal Auth and Storage tables. It cannot
  establish production parity, validate real file access or prove recovery
  after a committed release.

### Shared accounts and builds

- Registration on both clients requests a pending Employee account. A regional
  Director receives an inbox notice. The submitting client checks approval with
  an opaque 30-minute receipt. An approved user still signs in explicitly.
- The same staff login handles employee IDs and verified Google accounts.
  Existing matching accounts retain their ID, region and role. The server
  checks the Auth session, Google identity and verified email. New passwords
  are hashed. Legacy credentials still require a production migration and review.
- The build checks reject mixed project targets. Local Vite development stops
  if configured for production. Use `npm run pilot:local` from `taskflow-app`.
- All 57 Node tests and eight rollback SQL suites passed. Chrome exercised
  registration from the APK web bundle, pending access denial, Director approval,
  receipt delivery, login on web and the 1.4 and 1.5 APK bundles, and restoration.
  Chrome simulated the native bridge. The SQL test used synthetic Auth records
  to verify that a Google session and a manual session saw the same assignment.
  Browser fixtures checked Google PKCE exchange and replay rejection on web,
  Android warm return and Android cold launch. All disposable enrollment
  accounts and their test notifications were removed after verification.
- The staging certificate matches 1.3 and 1.4. The web bundle on port 4176 matches the
  tested build. [Open web staging](http://127.0.0.1:4176/). The versioned
  artifacts are in `taskflow-app/.cache/staging-builds/`.

### Next checks

1. Complete [Google sign-in](taskflow-app/ANDROID.md#staging-google-sign-in)
   on the local web pilot with the same test account and compare one assignment
   on both clients. Check pending access and Director approval with a new test
   identity. Verify account switching and both warm and cold Android returns.
2. Run the [read-only inventory](supabase/tests/release-compatibility.sql) on a
   sanitized copy of the existing backend. It passed the 24 shared prerequisites on
   staging and correctly detected the pilot-only routines. Production was unavailable
   in the connected Supabase workspace. The September 2 schema snapshot includes
   the existing staff columns, optional email and legacy login. It predates the
   shared schedules, mobile sessions and enrollment procedures. Rehearse the upgrade and rollback with the
   current main website and a representative copy of its policies, data shapes and
   storage paths. The pilot access migration is specific to staging.
3. Check the installed version in Android **App info**. If it is 1.3 or 1.4,
   open `TaskFlow-Staging-1.5.apk` over the existing installation and choose
   **Update**. Keep the existing installation and data. Confirm version 1.5-staging
   (build 6), then verify the device checks below. Complete
   40 normal task and chat observations with at least 95% visible within 60 seconds,
   no duplicates, misrouting or wrong-account disclosure. Recheck browser push,
   production signing, download access, Firebase and release rollback before merge.

### Run the local release checks

In `taskflow-app`, use Node 24 and Chrome. Run `npm test`, `npm run test:upgrade`,
`npm run test:browser-push` and `npm run test:download`. These use fixtures.
See the [offline Android checks](taskflow-app/ANDROID.md#verify-an-update-without-publishing)
before handing out the APK. [Open the pilot site](http://127.0.0.1:4176/).

## Earlier checkpoint · Hosted notifications

Work paused after the hosted sender test. All 44 automated tests passed.
The Director's **Monitor → Phone tests** view is available on web staging.
Firebase accepted the 02:08:43 test alert in 0.68 seconds with the Mac sender
off. Lock-screen visibility for that alert and the 40-alert sample remain
unconfirmed. The Android APK and production system are unchanged.

Open [web staging](http://127.0.0.1:4176/) on the development Mac. The Android
package is `ph.gov.philfida.taskflow.staging`. Both use the hosted **taskflow-staging**
project. The phone does not need to reach the Mac to use tasks, chat, calendars
or the inbox. The [hosted sender](supabase/staging/SENDER.md) now runs in that
same staging project. The Mac sender is off. The website is local to the Mac.
Keep staging accounts and test data separate from live staff.

## Latest physical phone evidence

On 14 December the tester signed in with Google on a physical Android phone.
A read-only check confirmed a Google Auth session from Android linked to a
TaskFlow session. No account or device identifiers were collected in the report.
The desktop pilot reached Google's sign-in page. The same-account desktop login
and shared assignment check remain open. There was no Android alert registration
linked to the Google session at the time of the check. For a lock-screen test,
use **Settings → Android alerts**, enable **Tasks** and **Chat**, tap
**Send a test alert**, then lock the screen. Keep the combined Google approval
and cold-launch checklist item open until all its steps have been observed.

On 14 December at 02:08:43 Manila time the tester tapped **Send a test alert**
with the Mac sender stopped. The Supabase Edge Function returned HTTP 200,
claimed one alert and obtained one Firebase acceptance on attempt one in 0.68
seconds. Both Tasks and Chat were enabled on the single active phone.
The queue was empty and both scheduled jobs completed without failures. The tester previously reported the phone working. Lock-screen visibility
for this specific send still needs confirmation. The preceding validation sent
no message, and a simulated revoked device was skipped and removed.

Open **Director → Monitor → Phone tests** in the refreshed staging website.
Choose the test account and check the Tasks and Chat enrollment counts. Record
observed delivery and the destination of each tap. Use **Export results** to
save an anonymous JSON report. Local observations belong to this browser and
Director. The 40-alert pilot remains open. Test and simulated alerts are excluded.

## What is shared

TaskFlow has one React application, role model, Supabase schema and file store
per environment. Capacitor packages the interface with device storage, navigation
and push support. In staging, a web dispatch and the Android response update the
same task, thread and activity history. The pilot supports employee IDs and
Google sign-in and uses 15-second polling. Use only test accounts and fictional
work data. Production remains unchanged.

## History and current work

| When | State | Changes |
| --- | --- | --- |
| Through October 2026 | Historical | [Changelog](CHANGELOG.md) covers account administration, Google sign-in, files, announcements, push, scheduling and shared availability. |
| 13 December | Committed web baseline `635da29` | New role navigation, responsive task monitor, boards and lists, dispatch and profiles. |
| 13–14 December | Earlier development work | [Android plan](TaskFlow-Android-Plan.md), Capacitor, staff sessions, Android device registration, Firebase delivery, test builds and a separate pilot project. |
| 14 December | Earlier staging work | Notification destinations, file selection and private preview, announcements and receipts, task and notice archives, Director administration, personal reminders, travel and leave. The earlier session ended during the browser checks. |
| 14 December | Earlier staging build | Added a Records source to the unit monitor. Separated personal dispatches from other sources. Fixed Manila deadline conversion on create and edit, chat Unsend and read receipts, overlapping announcement panels and loss of the next login during sign-out. |
| 14 December | Account editor follow-up | A Records office was blank in the Director editor and a Records unit was blank in the profile. Both now show units and offices. Kept the Director's actions menu open during roster refresh. Added regression tests and rebuilt both clients. |
| 14 December | Hosted notifications | Added Director phone checks and local observation export on web staging. Moved Firebase delivery to the existing Supabase pilot, verified the schedule and stopped the local sender. The Android 1.3 APK is unchanged. |
| 14 December | 1.4 shared accounts | Added registration, Director approval receipts, Google callbacks, session checks and build target validation. |
| 14 December | 1.5 staging | Added device checklist, private browser alerts, APK verification, protected download tests and a local upgrade rehearsal. |

Working branch at verification was `codex/taskflow-interface`. The Android and
pilot work remains uncommitted. No changes were pushed or deployed to production.
The dates of existing deadlines were left as stored. Review older pilot deadlines
individually if they were entered before the time-zone fix.

## Database ledger

The hosted migration IDs below come from Supabase. The local patch timestamps
are earlier because the SQL files were created before application.

| Hosted version | Local source | Purpose |
| --- | --- | --- |
| 20261213154759 | [Baseline](supabase/staging/baseline.mjs) and [pilot](supabase/staging/20261213154254_staging_android_pilot.sql) | Isolated setup and session-bound data access |
| 20261213163756 | [Attachments](supabase/staging/20261213163627_pilot_task_attachments.sql) | Private file upload and signed previews |
| 20261213165936 | [Workspace](supabase/staging/20261213165358_pilot_workspace.sql) | Role scope, notices, archives, accounts and calendars |
| 20261213172045 | [Chat controls](supabase/staging/20261213171643_pilot_chat_controls.sql) | Check the verified sender ID before removing a message |
| 20261213173147 | [Chat receipts](supabase/staging/20261213173106_pilot_chat_receipts.sql) | Derive reader identity from the staging session and apply row policies |
| 20261213175810 | [Phone status](supabase/staging/20261213175800_pilot_phone_status.sql) | Read-only, same-region Director diagnostics, without device tokens or content |
| 20261213180539 | [Hosted sender](supabase/staging/20261213180352_pilot_hosted_sender.sql) | One-use scheduler proofs, pg_net and private cleanup functions |
| 20261213180752 | [Schedules](supabase/staging/20261213180726_enable_pilot_sender.sql) | Check the queue every ten seconds and maintain it every ten minutes |
| 20261213183154 | [Shared enrollment](supabase/migrations/20261213182323_taskflow_enrollment.sql) | Registration, private approval receipts, password hashing and verified Google login |
| 20261213183317 | [Pilot access](supabase/staging/20261213182324_pilot_shared_access.sql) | Same scoped access for manual and matching Google sessions |
| 20261213185330 | [Shared browser alerts](supabase/migrations/20261213184947_taskflow_web_push.sql) | Session-bound browser subscriptions and a single server claim per alert |

Use the baseline builder only for an empty staging project. Never replay it
on the existing project. The latest patches were rehearsed inside transactions,
applied to staging and checked again. A code rollback alone leaves these database
changes in place. Retain the previous compatible APK and web build together.
Keep the protected session, device and queue tables outside the exposed schema.

## Earlier test evidence for 1.3

| Area | Coverage |
| --- | --- |
| Director | Multi-person urgent dispatch, deadlines, edit, status changes from recipients, monitor, roster, archive/restore, announcement send/receive and receipts. Approved, edited, reassigned, deactivated, reactivated and permanently removed a disposable account. |
| Records | Dispatch, edit, monitor, task and chat attachments, announcements, bulk archive, restore and deletion with Director. |
| Unit Head | Personal assignment acceptance and completion, own dispatch and edits, Director and Records views, same-unit oversight and out-of-unit exclusion. Sent a dated announcement with an image to two recipients and checked both receipts. |
| Unit Personnel (Employee) | Personal assignments, acceptance, completion, chat replies, message removal by sender, notification destinations, personal notice archive and restore. |
| Across accounts | Search, filters, sort, list and board, profile designations, password mismatch, notification sound, mark read, clear inbox, sign-out, delayed account switching, reconnect, task history and role-specific navigation. |
| Positions and locations | All 29 role and location combinations were selected in the editor and verified in SQL through a Director account change and a fresh staff login. Director has 7 offices, Unit Head and Unit Personnel each have 5 units, and Records has both lists. The job designation is free text. A web Director changed a mobile Records user from Regional Office to Planning Unit and back. |
| Scheduling | Personal reminder create, cross-device edit and delete. Advance travel and leave from calendar and profile, validation, shared roster, dispatch warning and cancellation. SQL checks cover reminder privacy and overlapping schedules. |
| Android 15 emulator | Installed the prior APK and upgraded in place. Verified session restoration, then signed in and navigated each role on 1.3. Registered a device with Firebase. Observed real task and chat notifications and opened their matching destinations. Web Director saw the Android employee's reply and completion. |
| Automated checks | 44 passing Node tests. The four-role Chrome regression suite and six SQL suites passed across the two staging sessions. Browser checks used desktop and mobile sizes plus APK assets with a simulated bridge. |

The last account editor changes were tested on the local website and the
repackaged APK's web assets in Chrome. The emulator run preceded these edits.
The native files outside the web bundle and signature matched the emulator build
byte for byte. The APK passed signature verification with the 1.2 certificate.

The two original staging accounts remain available. All disposable accounts
were removed or deactivated. One test assignment received a reply from an
existing staging account. Its thread and the two linked, deactivated test
accounts were preserved. No test uploads remain in storage.

| Delivered file | SHA-256 |
| --- | --- |
| TaskFlow-Staging-1.5.apk | `a6f3ff055a9da57ad35bb5e11ce988623ade255f3b23dce3d8c23e3f0251d994` |
| TaskFlow-Web-Staging-1.5.zip | `e6eeb67a275464fb1e87e3193df25b544b31e54960904289387749583a08453c` |
| TaskFlow-Staging-1.4.apk | `9a4c1fdb326743595b4cc104c9e5f34d947df4ed6fae8f06adc6b50d79ce5fc2` |
| TaskFlow-Web-Staging-1.4.zip | `fc2fa321170c6ac0d9f79b148c65d0de328a88e331790528309735fbb974f36f` |
| TaskFlow-Staging-1.3.apk | `0f67cb2c06e949dc31a8ae459f21835c20131b78d86d44102ad924fe2ff37dd2` |
| TaskFlow-Web-Staging-1.3.zip | `013de2e8dbb35581a73ca825531c37aa40f8296b95fc2e445ae056728e4ebafc` |
| TaskFlow-Web-Staging-1.3-Phone-Tests.zip | `d2723c4a000725b92b8b3de9c93a7b59dec3e6cd99060af9cc2fc564c0343f6a` |

A previous tester saw a lock-screen test alert on a physical phone. The new
APK still needs physical-phone checks for the system file picker, camera provider,
hardware Back, permission denial, lock screen, battery restrictions, offline
recovery and delivery latency under normal use. External map searches, Google
OAuth, self-registration, closed-browser web push, production signing and the
hosted release portal were outside the manual-login pilot. A passing test in
this log applies to the named scenario only.

## Repeat verification

1. From `taskflow-app`, use Node 24 and `npm ci`, then `npm test`. For web
   staging, use `npm run pilot:local`. The ordinary development environment can
   target production. See [Android setup](taskflow-app/ANDROID.md) for local
   prerequisites and the private test account file. Keep credentials out of Git.
2. On idle staging, run [Android](supabase/tests/android.sql),
   [pilot delivery](supabase/staging/verify.sql),
   [workspace](supabase/staging/verify-workspace.sql),
   [roles](supabase/staging/verify-roles.sql), [phone status](supabase/staging/verify-phone.sql)
   [hosted sender](supabase/staging/verify-sender.sql), [enrollment](supabase/staging/verify-enrollment.sql) and [Web Push](supabase/tests/web-push.sql).
   They roll back their changes.
3. For the saved [Chrome regression suite](taskflow-app/qa/staging.mjs), use
   a fresh disposable set of accounts. With Chrome installed, export
   `TASKFLOW_QA_PREFIX` (WQ followed by five random uppercase letters or digits)
   and a random `TASKFLOW_QA_PASSWORD` of at least 16 characters in a private shell.
   Run [setup](supabase/staging/browser-fixtures.sql) using psql connected only to
   taskflow-staging, then `npm run test:staging` in `taskflow-app`.
   Use [cleanup](supabase/staging/browser-cleanup.sql) with the same environment.
   It stops if another account contributed to a fixture. Discard the credentials.
4. Rebuild the pilot APK with the established certificate and a higher
   version code. Verify the signature, both client endpoints and the actual
   upgrade before giving it to testers. Repeat cross-client checks on physical
   devices. A Firebase acceptance entry alone does not establish delivery.

### Repeat the 1.5 account checks

From `taskflow-app`, preserve the 1.4 APK at the versioned path above and build
1.5 as described in [Android setup](taskflow-app/ANDROID.md). Run
`node qa/prepare-enrollment.mjs` and `node qa/oauth.mjs` with Chrome installed.
The latter simulates the OAuth provider and makes no Google requests.

On isolated staging only, `node qa/enrollment.mjs` uses the Mac's private staging
Director fixture. It creates a disposable account and prints its QAEN identifier.
After each run, substitute that exact ID in a temporary copy of
[enrollment cleanup](supabase/staging/enrollment-cleanup.sql) and run it on
staging. It refuses to remove a fixture with unrelated activity.

## Next release steps

1. Keep **one TaskFlow backend** for both production clients. Validate the
   current production schema against a sanitized test copy and prepare incremental
   migrations for sessions, devices, alerts and the shared features. Compare
   grants and role rules with existing web, Google and registration flows.
   Never copy staging accounts, files, tokens or restrictive pilot setup into production.
2. Rehearse the web and Android upgrade together, including continued access
   from older clients. Verify all four roles against the same data, account
   changes, file access, calendar privacy, Google sign-in and recovery.
3. Use the [hosted staging sender](supabase/staging/SENDER.md) to complete
   the physical device pilot. Validate Google login, registration and session
   revocation on a test host. Use separate production credentials and review
   its scheduler with the agency before any deployment.
4. Use agency-controlled production signing, the production Firebase app and
   a protected download. Publish the matching web build, APIs and signed APK
   only after the release review. Preserve a tested rollback path.
5. At each change, prepend the date, commit or build, target environment,
   SQL versions, checks, outstanding issues and next action here. Add released
   changes and rollback notes to [CHANGELOG.md](CHANGELOG.md).
