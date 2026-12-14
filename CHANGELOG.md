# CHANGELOG — PHILFIDA TaskFlow

Change log **and revert handbook**. One entry per iteration. Newest first.

**The revert handle is the git commit hash.** This file does not snapshot code —
git already does. What it adds is the part git cannot recover: *what a change was
for*, *what else it touched* (SQL patches, Vercel env vars, Supabase state), and
*what has to be undone alongside the code* so a revert actually lands.

## [2026-12-14] TaskFlow 1.9.4 · Settings page, profile cards and update bell

[Direct APK](https://caraga-tms.vercel.app/android/download) · build 14
· SHA-256 `302192c905d5d62ec479f881999f206feddecd809ea5559a4b14ab298964849b`

**Settings** is a page within each role’s workspace. Personal details open first, with the existing restrictions for Google accounts and office assignment. Profile cards show account details and availability. The desktop sidebar becomes a compact tab bar on phones.

**Updates.** Web and Android release notices are inside the bell. Android also supports the system notification action when permitted. Migration `20261214074352` creates one informational entry for each existing active account, visible to older Android clients using the direct inbox query. The existing owner restriction still applies. The 1.9.2 bell only marks the message read, so its instructions lead to the existing Settings button. The button downloads the latest published APK from TaskFlow.

**Verification.** Chrome used synthetic accounts to exercise all roles on both bundles. Tests include repeated saves, retry, navigation and update discovery. The 1.9.2 bundle used real public file bytes with a simulated device bridge. The migration suite checks legacy Android visibility, ownership, web and snapshot isolation, and profile persistence.

**Recovery.** Withdraw build 14 by marking only its release unpublished. Keep the download service and staff inbox restrictions. The compatibility notice can be retired by removing only rows flagged `LegacyAndroidUpdate`. Publish a higher signed build for already upgraded phones.

## [2026-12-14] TaskFlow Android 1.9.3 · Update alerts and direct downloads

[Direct APK](https://caraga-tms.vercel.app/android/download) · build 13
· SHA-256 `5caa1983e0c5fc93050f97c9e444970f8f6c7b58428fb3ca9382c694b5e6a458`

Android now includes the workspace and duplicate submission fixes below. Open 1.9.3 once to begin checking for future releases in the app and in the background. Allow notifications in **Settings → App update alerts**. The web workspace displays a dismissible Android release notice.

Older downloads redirected to a temporary storage URL. Commit `0e2e577` keeps the storage signature on the server and serves full or resumed downloads through TaskFlow. The app reuses one transfer per version. It checks the APK size and SHA-256 before opening the Android installer for confirmation.

**Checks.** An Android 15 emulator upgraded from 1.9.2, launched 1.9.3 and ran its background job. Native tests covered notification deduplication, staff alert cleanup, a real public download and the installer URI. Chrome exercised a simulated future update, 25 rapid taps, interrupted downloads, permission handling and rejection of external links or invalid files.

**Recovery.** Withdraw build 13 by marking only that release unpublished. Keep the direct download endpoint and the additive database migrations. To replace an installed build, publish a higher version signed by the same certificate.

## [2026-12-14] TaskFlow web 1.9.3 · Concurrent work and repeat submissions

**Workspace.** Web refreshes previously requested six collections independently. With a 1,000-row REST limit, older tasks and comments filled the page and hid recent work. Migration `20261214064825` adds a single caller-scoped snapshot. It keeps the 20-item bell preview and sends only a revision when the workspace is unchanged. The browser queues one follow-up read during a slow refresh.

**Writes.** The previous status update could run twice, and a dispatch to 50 people could start 100 follow-up writes. Task, history and inbox changes now commit together. Accept and Complete check the current state. Retrying an unchanged dispatch, chat message, announcement or report in the same open form and login reuses its ID and uploaded paths. Login and task buttons guard pending actions. Migration `20261214065817` evaluates the retry policy's session header once per query.

**Checks.** The [load test](taskflow-app/qa/CONCURRENCY.md) exercised 50 simultaneous PostgreSQL sessions, 1,500 tasks, 3,000 comments, competing writes and a lost chat response. All 71 Node tests, 25 compatibility checks and nine SQL suites passed. Production SQL verification used synthetic records rolled back in the same transaction.

**Recovery.** Restore web commit `05dd6f9` if needed. Both migrations are additive and the previous client still uses its existing endpoints. Installed Android 1.9.2 clients need a newer signed app to use the new refresh and submission paths.

## [2026-12-14] TaskFlow 1.9.2 · Task notifications, Wellness Leave and report deletion

[Web workspace](https://caraga-tms.vercel.app/) · [Android update](https://caraga-tms.vercel.app/android) · build 12
· SHA-256 `f023c32d11e28d3e81e5e30e65d520662f2df2077b0a85df9add25f809bd339c`

**Notifications.** Select a task notification to open the assignment in My tasks or Monitor. TaskFlow selects the matching unit dispatch source, clears filters that hide the assignment, and expands and highlights the exact task. Use **Back to notifications** to reopen the bell or **×** to collapse the task. **See more** reveals longer instructions or five more inbox entries. Chat alerts still open the conversation.

**Leave.** Wellness Leave is available in Calendar, Schedule Leave and Edit availability.

**Reports.** Expand your own suggestion or bug report, choose **Delete report** and confirm. Migration `20261214025248` checks the signed-in author and region. Deletion removes the report from the regional inbox along with its screenshots, regardless of status. Administrators retain their existing review permissions.

**Verification.** 66 Node tests, 25 database compatibility checks and eight SQL suites passed. Synthetic accounts covered all five roles on both bundles, including deletion, cancellation, denied requests, duplicate task titles, hidden assignments, chat and the three leave controls. The signed Android update installed over 1.9.1 and launched on an Android 15 emulator.

**Recovery.** Restore the web deployment at `c2b2dad` and unpublish build 12. Installed clients need a higher signed version. To disable deletion, restore the private feedback function from `20261213224500` with `CREATE OR REPLACE`. Reverting the function cannot recover deleted reports.

## [2026-12-14] TaskFlow 1.9.1 · Android downloads, regional feedback and profile photos

[Android update](https://caraga-tms.vercel.app/android) · build 11
· SHA-256 `86f2e9f844cc9dc9ad954a5776fbb08fdfc72f45b15686a9ef28064fc56dc4fe`

**Settings → Update TaskFlow** previously opened a browser and stopped tracking the update before any bytes were saved. The signed URL expired after 60 seconds. In the release check, a delayed range request failed after 85 seconds while the QR route still worked.

Android now queues the displayed version through the system download manager, reconnects when Settings reopens and verifies the size and SHA-256 before offering **Open Downloads**. Older Android clients receive a stable link that obtains a fresh signature when fetched. If an older browser still stalls, open the Android page directly to install 1.9.1.

**Regional feedback.** Migration `20261213224500` adds private reports and screenshots. Directors, Records, Unit Heads and Employees use **Suggestions** to send a title, subject and up to five screenshots of 5 MB each. Administrators receive their own region’s reports in **Suggestion inbox**. The sender can see the status in **My reports**. First access and recovery now have a **Show passwords** toggle.

**Profile photos.** Current roster photos replace initials in chat, tasks, availability, assignment controls and the inbox. Directory and task portraits remain visible on narrow screens. Missing photos fall back to initials.

**Verification.** All 64 Node tests, 25 database compatibility checks and eight SQL suites passed. Tests covered role and region isolation, five screenshots, the exact 5 MB boundary, the visibility toggle, and changing and removing a portrait with chat open. The signed bundles passed the Settings simulation, public QR download, five-role, login, notification and tour checks. The Android 15 emulator downloaded build 10 with the new native code both immediately and after 67 seconds offline. Both copies matched the release digest. The signed build 11 installed over build 10 and launched.

**Recovery.** Unpublish build 11 and restore the web deployment at `ecc632b` if needed. Devices already updated need a higher signed version. Keep the additive feedback migration and any submitted reports. To disable feedback during recovery, revoke execute on both feedback functions from anon and authenticated.

## [2026-12-14] TaskFlow 1.9 · Regional administrators and profile photos

[Website](https://caraga-tms.vercel.app/) · [Android update](https://caraga-tms.vercel.app/android) · build 10
· SHA-256 `3f54d19ce187f0b5fdb2587abb3f152373c95b82452aa21b05a49c1380145470`

**My profile → Add photo** accepts JPG, PNG and WebP up to 10 MB for all five roles. Review the square crop, then choose **Save photo**. The saved portrait is at most 320 pixels across. **Change photo** and **Remove** are available on both clients.

Migration `20261213221156` adds regional administration, reserved usernames, a private code exchange and an activity log. Each Administrator can manage their region’s staff including its Director, approve requests, edit details and photos, initiate password recovery, post updates and use Developer tools. Administrators cannot create or assign work. Existing assignment scopes are unchanged.

**Verification.** 64 Node tests, 25 database compatibility checks and seven SQL suites. Both release bundles passed the five-role browser walkthrough, 10 MB upload boundary, photo removal, editing and guided tour. The signed 1.9 update installed over 1.8 on an Android 15 emulator. Device tests used a separate debug package. No physical phone or real staff password was used.

**Recovery.** Follow [regional access and recovery](supabase/operations/REGIONAL-ACCESS.md). Restore the web deployment at `e90fe65` and unpublish build 10. Devices already updated need a higher signed version.

## [2026-12-14] TaskFlow 1.8 · Android home screen widget

[Android update](https://caraga-tms.vercel.app/android) · Android version code 9
· SHA-256 `5cb1afdc5cf241bd39109a864dc155d13b22a8ba45ab17887e637f547fe3752e`

Enable **My profile → Settings → Home screen widget → Show my tasks** and
tap **Add to home screen**. The resizable green and gold widget shows the
open count and fades between up to five of your open tasks in deadline order.
Tap the arrow to refresh or the bar to open TaskFlow. The Android workspace
tour points to the switch.

The widget uses the current session with the existing profile and task
access checks. Android can delay background refresh and idle cleanup.
Signing out or turning the switch off clears the display.

Checked 62 automated tests, native Android tests, the four-role tour on web
and Android, and simulated Google returns. On the Android 15 emulator, tested
the launcher, staging sync, a forced background job, empty assignments and
sign-out using a temporary employee. Installed the signed update over 1.7.
A physical phone and production staff credentials were not used.

**Recovery.** No backend migration or server function changed. Revert the
code to `c1f3c58` and set `published=false` for version code 9 to offer 1.7.
Installed 1.8 clients need a new signed build with a higher code.

## [2026-12-14] TaskFlow 1.7 · guided workspace tour and mobile launch

[Web workspace](https://caraga-tms.vercel.app/) · [Android update](https://caraga-tms.vercel.app/android)
· Android version code 8 · SHA-256 `d078af9888d011c23fcaf2d5a323464105a9309c04631d23c3e00aca5532240c`

The tour starts once per account and role on each device. Use **My profile →
Settings → Workspace tour** to replay it or enable **Show at every sign-in**.
The spotlight follows the visible control as the tour opens role-specific
tabs, forms and settings. Back, Next, Skip tour and Escape work without
submitting a task. Opening a notification takes priority over the tour.

Selected navigation, filters, expanded tasks and checked recipients have
stronger visual feedback. The new leaf and check mark appear on the web and
Android launchers. Android fades the complete launch surface, with space around
the icon for the system mask. The agency seal stays in the workspace.

Verified with 62 automated tests, offline walkthroughs for four roles on both
clients, an empty workspace, repeat sign-in and screen resizing. Android 15
emulator checks covered installation over 1.6, cold launch and the login screen.
The role checks used synthetic accounts. Physical-device testing remains open.

**Recovery.** No database migration or server function changed. Restore the
web deployment at `6da0667` and set `published=false` for version code 8 to
offer 1.6 again. Devices already running build 8 require a newer signed build.

## [2026-12-14] Android downloads without a staff account

Open [TaskFlow for Android](https://caraga-tms.vercel.app/android) from the sign-in
screen or share the page directly. Use the button or scan the visible QR code.
The code points to [the latest published APK](https://caraga-tms.vercel.app/android/download).
Each request gets a new 60-second link. The bucket stays private. The public API
returns version, size and checksum information and omits internal release notes.
Workspace access and push delivery still require staff authorization.

This updates the website and the `taskflow-services` Edge Function. The signed
1.6 APK and database schema are unchanged. To withdraw a release, unpublish its
row. To restore staff-only downloads, revert this change and redeploy both the
web app and `taskflow-services` from `7f29300` with JWT verification enabled.

## [2026-12-14] TaskFlow 1.6 for Android and Caraga TMS

[Web workspace](https://caraga-tms.vercel.app/) and [staff download](https://caraga-tms.vercel.app/android)
use the existing live Supabase project. Refresh the web page and sign in again.
Install Android build 7 separately from the staging app. Select alerts in Settings.
The APK SHA-256 is `4d3378c20fc676b2f62371b83d56cd40b7a0471ef5f70feb813839d4cf27b137`.

- The five incremental December 13 UTC migrations cover Android, enrollment,
  browser push, staff access and scheduled delivery. They retain staff IDs,
  assignments, messages and files. Pilot accounts, files and credentials stay in staging.
- Both clients use verified sessions. Employee ID login upgrades eligible legacy
  passwords after verification. Google-only accounts keep their sign-in method.
- The [release guide](taskflow-app/ANDROID.md) covers signing, links, the private
  APK bucket and the two JWT-protected Supabase functions. No signing or sender
  secrets belong in Git or in the web bundle.
- Checked APK identity, certificate, callback and backend, 59 automated tests,
  synthetic upgrade and rollback, the live schema in a rolled-back transaction,
  and simulated Google returns on web and both Android launch paths.
  Production phone sign-in, battery behavior and timed delivery remain field checks.

**Recovery.** To withdraw this APK, set `published=false` for version code 7 in
`public.android_releases`. Pause Android delivery with
`select cron.unschedule('taskflow-sender');`. Preserve production data, session
checks and password hashes. The preceding web revision `635da29` cannot use the
new access policies. Deploy a compatible web fix and, for Android, sign a higher
version code with the same key. Withdrawing the APK does not remove existing installs.

## [2026-12-14] Google sign-in enabled for web and Android staging

Configured a shared Google Web application client, the Supabase callback and
two exact return URLs for staging. The initial client secret was exposed in a
browser tool response. It was disabled and replaced before use. Only the
replacement was configured in staging Auth. No APK rebuild, production
change or merge was needed.

`npm run test:staging-google` verifies the hosted authorization redirects and
both cancellation destinations without account access. A tester also signed
in on a physical Android phone. Staging confirmed a matching TaskFlow session.
See [staging status](STAGING.md) for the remaining web and device checks.
To stop new Google sign-ins,
disable Google in staging Auth only and reload both clients. Existing sessions
need separate revocation if required. Employee ID login remains available.

## [2026-12-14] Staging 1.5 build 6 · Updates and delivery checks

Added offline APK verification, private bucket and upload integrity checks,
session-bound Web Push, generic browser alerts, device check reporting and
a local database upgrade and rollback rehearsal. The four-role Chrome flow,
employee approval and simulated closed-tab push and download tests passed.
See [the handoff](STAGING.md) for the remaining physical and release checks.

Only staging received `20261213185330`. Existing Web Push subscriptions need
renewal at sign-in. Roll back a pilot client using the retained 1.4 web build
and a higher Android version signed with the same test certificate. Preserve
the session protections. The old sender and ID-only subscription routines are
incompatible with the new Web Push contract. No production change or merge.

## [2026-12-14] Shared web and Android accounts · staging 1.4 build 5

Caraga TMS remains the main website. One React app and one backend per
environment serve web and Android. Added pending registration, Director
approval receipts, verified Google session handling, and build checks that
prevent mixing staging and production. See [staging status](STAGING.md) for
checks and open release gates. The test OAuth client was configured after this build.

Only staging received `20261213183154` and `20261213183317`. No production
release or merge. If a client rollback is needed, keep the upgraded login
and password verifier for accounts with hashed passwords. Restore the last
compatible web build and use a higher version code with the same certificate
to roll back Android code. Preserve account data and the hosted sender.

## [2026-12-14] Hosted Android sender and phone checks on staging

The existing Supabase staging project now processes mobile alerts. The Mac
sender was stopped after validation. The Director can open **Monitor → Phone
tests** to compare Firebase receipts with observed outcomes and export a local
test report. The Android 1.3 package is unchanged.

See [the deployment ledger](STAGING.md) for the three migrations and test
results. Follow the [sender runbook](supabase/staging/SENDER.md) before
starting the Mac fallback or rotating the dedicated staging identity.
Rolling back a website leaves the hosted schedules running.

## [2026-12-14] Android and web staging work in progress

See [the staging handoff](STAGING.md) for the current build, test evidence,
open items, and the production release checklist. The source changes are
uncommitted. Keep pilot SQL, test accounts and private build inputs out of
the production deployment.

- The existing React client now also runs in Capacitor. Both pilot builds
  use the same hosted staging database, staff sessions, inbox and attachments.
- Added Android device registration, a Firebase sender, alert routing, photo
  selection, private previews, shared calendars and roster updates.
- Added staging support for announcement receipts and archives, assignment
  editing and archives, and Director account administration.
- Reverting local code does not undo hosted database migrations. Keep the web
  build and APK compatible with the installed session API during rollback.

## [2026-12-13] TaskFlow interface at `635da29`

- Updated role navigation, responsive boards and lists, dispatch, chat,
  calendars, profiles and the staff directory. This is the last committed
  web baseline before the Android work. The earlier session verified the
  deployed interface. No Android pilot migrations were part of this commit.

## [2026-10-13] Scheduling welcome and pending application updates

- Show one shared travel/leave welcome modal for every role on sign-in, including advance filings as soon as the roster refreshes (within 15 seconds for other accounts).
- Save the automatic-popup opt-out per account and browser; keep the Scheduled button available to reopen and reset it.
- Keep personal calendars and automatic status changes restricted to their owner. Clear stale account data on logout and ignore late sync responses from another account.
- Include pending shared scheduling, multiple-recipient dispatch, chat read matching, push subscription, and local-development changes; preserve newer GitHub profile and mobile download improvements.
- Validation: React interaction tests for all four roles and advance filings, system regression suite, production build, and live deployment verification.
- Revert handle: release commit containing this entry. Reverting code does not remove shared schedules or reverse previously applied database SQL. The chat read SQL patch was applied to production after local verification; reverting code does not undo that patch. Production database backups are intentionally excluded from GitHub.

## How to use this file

**Adding an entry** — at the end of every iteration, before or right after the
commit, prepend a new `## [YYYY-MM-DD] <short title>` block using the template at
the bottom. Fill in the commit hash once you have it (`git rev-parse --short HEAD`).

**Reverting one iteration:**

```bash
git revert --no-commit <hash> && git status
```

Then read that entry's **Revert notes** — code alone is usually not the whole
change. If the entry lists a SQL patch, the database still has it: undo it by
hand in the Supabase SQL editor, or leave it (most patches here are additive and
harmless to leave in place — the entry says which).

**Going back to a known-good point** (does not rewrite history):

```bash
git checkout <hash> -- taskflow-app/src
```

**Inspecting before deciding:**

```bash
git show --stat <hash>
```

**Rules of the road**
- Never `git push --force` to `main` — this repo has no tags and no release branches; force-pushing is the one action nothing here can recover.
- Database patches are forward-only. There are no down-migrations. Anything destructive gets a `-- REVERSE:` comment block at the top of its `.sql` file.
- `main` is deployed to Vercel on push. A revert is a deploy; treat it as one.

---

## [UNRELEASED] — working tree, not yet committed

**Status:** repo cleanup + change tracking + the local-development isolation plan.
Five files deleted, seven dangling references repaired, `npm run build` green.

- `supabase/` — **new.** 17 ordered migrations reconstructing the schema, a fabricated `seed.sql`, and a README explaining what the set is and is not. Nothing executed — the CLI is not installed, so first `supabase db reset` will likely surface ordering issues.
- `CLAUDE.md` — the applied-patch list was **incomplete**: it omitted `add-region-column`, `add-checkbox-columns`, `google-auth-rls-patch`, `comments-google-auth-update-policy`, `storage-anon-policy-patch`, and `supabase-manual-mode-rls-patch`, all of which the running code depends on. Also documents two pieces of production drift no file reproduces.
- `LOCAL_DEV_SETUP.md` — **new.** Complete step-by-step runbook (Steps 1–6). Step 1b corrected: the original said to use the direct connection on 5432, but on projects created since early 2024 that host is IPv6-only, so it fails on IPv4 networks with an error that looks like a network fault. The session pooler (also 5432, different host *and username*) is now the recommended default; the transaction pooler on 6543 still cannot be used at all for a local Supabase sandbox that cannot reach production, plus the deferred promotion path. Written, not yet executed. Root cause it addresses: `.env.local` points at the production project, so `npm run dev` has been writing live data.
- `taskflow-app/src/lib/supabase.js` — `validateEnvironment()` now accepts a local Supabase stack. It rejected any non-`https://` URL and any key not starting with `sb_`, and in dev those errors *throw* at module load rather than warning, so the app would not have rendered against `http://127.0.0.1:54321` with its JWT key. Both rules are gated on a new `isLocalSupabase` test; a deployed build has an https URL, so production validation is unchanged. The pattern is anchored both ends and matches only `127.0.0.1`/`localhost` plus a port — verified against 9 cases including `http://127.0.0.1.evil.com:80` and `http://localhost:1@evil.com`, both correctly rejected. `npm run build` green.
- `CLAUDE.md` — new top section "Local must never touch production", placed above the auth rules because it gates every other action.

- `.gitignore` — now ignores `.claude/settings.local.json` (previously only covered by a *global* excludes file on one machine, so any teammate cloning this repo would have committed their own local permission settings) and `.cache/` / `.turbo/`.
- `taskflow-app/.vercelignore` — added `.agents` and `.claude`, so the ~40 vendored Supabase agent-skill markdown files stop being uploaded on every deploy. Build output is unaffected.
- `CLAUDE.md` — change-tracking section, `## Current status` section, and the announcements feature (tables, RPCs, components, patch file) which was entirely undocumented.
- `CHANGELOG.md` — this file, new.
- `cleanup-demo-announcements.sql` — widened from "delete the three DEMO
  announcements" to also delete the demo announcement and the demo task
  (`Submit Q3 Regional Compliance Report`) created for the user-guide
  screenshots. Fixes a real bug in the original: `select "ID" from "Tasks"`
  silently resolved to the outer table's `"ID"` (a correlated reference) and
  failed with `text = integer`; every subquery now names `"TaskID"` explicitly.

- `SYSTEM_DOCUMENTATION.md`, `DATABASE_RESTART_TUTORIAL.md`, `PHILFIDA_TASKFLOW_MANUAL.md`, `taskflow-app/README.md` — the seven references to the deleted `supabase-migration-v2.sql` now point at `complete-database-schema-fixed.sql` and the patch list in `CLAUDE.md`. One of them (`README.md:248`) was a broken link before this change: it pointed at `./taskflow-app/supabase-migration-v2.sql` from inside `taskflow-app/`.

### Deletions — repo cleanup

| File | Why it can go |
|------|---------------|
| `taskflow-app/supabase-migration-v2.sql` | Adds `Users."Unit"` and `Users."AccountStatus"`. Both are in `complete-database-schema-fixed.sql` (lines 17, 22) with indexes. `DATABASE_RESTART_TUTORIAL.md` already calls running it "safe but usually redundant". **Removing it requires editing 4 docs that reference it** — `SYSTEM_DOCUMENTATION.md` (2×), `PHILFIDA_TASKFLOW_MANUAL.md`, `DATABASE_RESTART_TUTORIAL.md` step 5, `taskflow-app/README.md` (3×). |
| `taskflow-app/UI_IMPLEMENTATION_GUIDE.md` | April 2026 design *proposal* with a three-phase checklist for work that shipped. Nothing links it, and it documents `GovHeader.jsx`, which no longer exists. The CSS it proposed (`ui-enhancements.css`, `.card-enhanced`, `.btn-enhanced`) **is still live and imported** by `src/index.css:10` — keep the CSS, drop the guide. |
| `taskflow-app/.gitignore` | Every pattern is already covered by the root `.gitignore`. Two ignore files for one repo is two places to look. |
| `taskflow-app/.env` | Every line is a comment — a placeholder duplicating `.env.local.example`. Vite loads it before `.env.local`, so it contributes nothing but confusion. **Untracked: git cannot restore it.** |
| `taskflow-app/dist/` | 3.1 MB of build output. Regenerate with `npm run build`. **Untracked, but fully regenerable.** |

**Revert notes:** the three deletions are staged, not yet committed — recover any
of them right now with `git restore --staged --worktree <path>`, or with
`git checkout <hash>~1 -- <path>` once committed. `.env` and `dist/` were never in
git: `dist/` was rebuilt by the verification build, and `.env` held only comments.

### Deliberately kept

- **Root `*.sql` patch files** — the hand-applied replay history. `DATABASE_RESTART_TUTORIAL.md` depends on them in order. Not clutter.
- **`taskflow-app/.agents/skills/**` (40 files) + the `.claude/skills` symlinks** — a deliberate vendored install pinned by `skills-lock.json`. Redundant if every contributor has the Supabase skill plugin, but that is not this repo's call to make. Now excluded from deploys instead.
- **`cleanup-demo-announcements.sql`** — meant to be run once and deleted. It has not been run yet.
- **`public/google158d2925800a6a22.html`** — Google Search Console domain verification. Looks like junk, is not.
- **`README.md`, `SYSTEM_DOCUMENTATION.md`, `PHILFIDA_TASKFLOW_MANUAL.md`** — badly stale (three roles, 30-second polling, no announcements, no `Records`), but user-facing documentation is a rewrite, not a delete.

- `cleanup-demo-announcements.sql` — widened from "delete the three DEMO
  announcements" to also delete the demo announcement and the demo task
  (`Submit Q3 Regional Compliance Report`) created for the user-guide
  screenshots. Fixes a real bug in the original: `select "ID" from "Tasks"`
  silently resolved to the outer table's `"ID"` (a correlated reference) and
  failed with `text = integer`; every subquery now names `"TaskID"` explicitly.

**Revert notes:** `git checkout -- cleanup-demo-announcements.sql`. Code-only,
nothing applied to the database — this is a one-off script that has not been run.
It is meant to be run once and then deleted.

---

## [2026-08-14] Refactor, announcements feature, bug fixes — `7235a5c`

Umbrella commit for the announcements iteration. The commit itself only adds
`.gitignore` (46 lines: env files, keys, DB dumps, PDFs, the `__seed.html` test
scaffold); the feature landed across `020c706`, `38ec5bf`, `16c48e3`.

**Revert notes:** reverting `7235a5c` alone only restores the old `.gitignore`
and will start tracking build output and env files again. Don't. To back the
announcements feature out entirely, revert `16c48e3`, `38ec5bf`, `020c706` in
that order, then drop the tables (below).

---

## [2026-08-14] Google sign-in for existing users; uniform sidebar header — `16c48e3`

Fixed Google OAuth failing for users who already had a `Users` row; unified the
sidebar header across the four role pages; removed dead code.

**Revert notes:** code-only. Reverting re-breaks Google sign-in for existing
users — the manual Personnel-ID path is unaffected and remains the fallback.

---

## [2026-08-14] "Read more" opened the list, not the announcement — `38ec5bf`

`AnnouncementPopup` "Read more" navigated to the announcements tab instead of the
specific announcement.

**Revert notes:** code-only, cosmetic. Safe to revert in isolation.

---

## [2026-08-14] Add announcements — `020c706`

New feature. Director / Records / Unit Head compose an announcement, pick
recipients, optionally attach files and set an expiry. Recipients get a popup on
next sign-in until dismissed, then can archive it.

- Code: `components/AnnouncementPopup.jsx`, `components/AnnouncementsTab.jsx`,
  announcement functions in `lib/api.js`, tab wired into all four role pages.
- **Database: `announcements.sql` — applied.** Adds tables `Announcements` and
  `AnnouncementRecipients`, three indexes, RLS read policies for `anon`, and the
  SECURITY DEFINER RPCs `create_announcement`, `set_announcement_state`,
  `archive_announcement`.

**Revert notes:** reverting the code leaves the tables in place, which is
harmless — nothing else reads them. To remove the database side too:

```sql
drop table if exists public."AnnouncementRecipients";
drop table if exists public."Announcements";
drop function if exists public.create_announcement(text,text,text,text,timestamptz,text[]);
drop function if exists public.set_announcement_state(bigint,text,boolean,boolean,boolean);
drop function if exists public.archive_announcement(bigint,text,boolean);
```

**This destroys every announcement and every per-recipient read state.** Export
both tables first if the data matters.

---

## [2026-08-14] Failed availability write looked successful — `77e9776`

A failed presence/availability write reported success to the person making it.

**Revert notes:** code-only. Reverting reintroduces silent data loss on presence
updates. Don't revert this one on its own.

---

## [2026-08-13] Docs: bring CLAUDE.md in line with the system — `126a71f`

**Revert notes:** documentation only, zero runtime effect.

---

## [2026-08-13] Remove the Action/Routing Slip feature — `8730273`

All client code for routing-slip printing and the signatory setting deleted.

**Revert notes:** the database still carries `Users.SignatoryName`,
`Users.SignatoryDesignation` and `director_update_signatory()` — unreferenced but
intact, so reverting the code restores a working feature with no SQL replay.
`optional-drop-signatory.sql` would drop them; **it has not been applied**, and
if it ever is, this commit stops being cleanly revertible. That file also
re-creates `login_user()` in the same transaction — the two steps must run
together or login breaks.

---

## [2026-08-13] Move to Node 24 for Vercel — `3e22796`

`engines.node: "24.x"` in `taskflow-app/package.json`.

**Revert notes:** code-only, but must match the Node version configured in the
Vercel project settings. Reverting here without changing Vercel gets a build
mismatch.

---

## [2026-08-13] Presence flip-flopped every 30s; exclude /api from SPA rewrite — `a47fea2`

Two fixes: presence oscillating on the polling interval, and `vercel.json`
rewriting `/api/*` into the SPA so `/api/push-send` never reached the function.

**Revert notes:** touches `vercel.json`. Reverting breaks web push in production
(the function stops being reachable) while leaving dev unaffected — an easy one
to miss locally.

---

## [2026-08-13] Connection probes used select('count') — `78a1355`

`select('count')` on `Users` needs table-wide SELECT, which `anon` does not have
after the password lock-down. Probes a granted column instead.

**Revert notes:** code-only. Reverting makes every connection probe fail with
`permission denied for table Users` as long as `SECURITY-lock-passwords.sql`
stays applied — which it must.

---

## [2026-08-13] Ambiguous column reference in login_user() — `67805f6`

**Revert notes:** SQL, applied by hand. Reverting the file does nothing on its
own; the live function must be re-created from whichever version you want. Do not
revert — the older definition fails at runtime.

---

## [2026-08-13] Stop exposing plaintext passwords via the anon key — `ffc4608`

**Security fix.** `SECURITY-lock-passwords.sql` — applied. Withholds
`Users.Password` from the `anon` role by column grant and adds the `login_user()`
SECURITY DEFINER RPC so the comparison happens inside the database.

**Revert notes: do not revert.** Undoing the grant republishes every password to
anyone holding the publishable key. The code depends on it too — `select('*')` on
`Users` now fails by design, and several call sites were rewritten to name
columns explicitly.

---

## [2026-08-13 and earlier] Pre-log history

Commits before `ffc4608` predate this file: `257aeeb` (UI standardization, map
venue picker, web push), `4d9854a`, `5148545`, `a09c513`, and earlier. Read them
with `git show --stat <hash>`. Treat them as one baseline rather than individually
revertible points — several have terse messages and mixed concerns.

---

## Entry template

```markdown
## [YYYY-MM-DD] Short title — `<short-hash>`

What changed and why, in two or three lines.

- Code: files or areas touched.
- Database: `patch-name.sql` — applied / not applied / n/a.
- Env / infra: new Vercel or `.env.local` variables, or n/a.

**Revert notes:** what `git revert <hash>` restores, what it does NOT undo
(applied SQL, env vars, storage objects), and whether reverting is safe.
```
