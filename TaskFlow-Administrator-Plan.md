# TaskFlow regional Administrator plan

See the [1.9 release notes](CHANGELOG.md) and [operator instructions](supabase/operations/REGIONAL-ACCESS.md) for the implementation and recovery procedure. All five roles can now use **My profile → Add photo** to save a portrait from an image up to 10 MB. Administrators can also edit regional staff photos, names, roles, unit, office, designation, signatory details, availability and account access. Email changes require the owner’s confirmation.

**Proposed on 14 December 2026 · Web and Android · Based on release 1.8 (`e90fe65`)**

Give each of TaskFlow’s ten regions one **Administrator** account. It has the Director’s regional workspace, manages every account in that region including the Director, and adds password recovery and developer tools. **An Administrator cannot create, assign, dispatch or reassign tasks.** Directors, Records and Unit Heads keep their existing assignment permissions and limits.

For example, `R4 dev` can approve a Region IV employee on Android, reset the Region IV Director’s TaskFlow password and publish an update from the website. It cannot manage Region VI or change who owns a task.

## Accounts and first sign-in

Use the existing [region list](taskflow-app/src/lib/api.js). Both platforms use the same account, password and region. The [registration rules](supabase/migrations/20261213182323_taskflow_enrollment.sql) exclude spaces from stored IDs. Accept both spellings below in **Employee ID or username**. Map only these reserved aliases to their stored IDs and leave existing staff IDs unchanged.

| Region | Sign-in name | Stored ID |
| --- | --- | --- |
| Region I | `R1 dev` | `R1dev` |
| Region IV | `R4 dev` | `R4dev` |
| Region V | `R5 dev` | `R5dev` |
| Region VI | `R6 dev` | `R6dev` |
| Region VII | `R7 dev` | `R7dev` |
| Region VIII | `R8 dev` | `R8dev` |
| Region IX | `R9 dev` | `R9dev` |
| Region X | `R10 dev` | `R10dev` |
| Region XI | `R11 dev` | `R11dev` |
| Region XIII | `R13 dev` | `R13dev` |

**Initial password** — Use `password` for all ten disposable local test accounts. In production, entering `password` for a reserved ID opens only the activation screen. Since the usernames and starter value are predictable, require a separate, expiring, single-use activation code delivered privately to the named regional administrator. The starter value alone must never open a workspace.

1. Provision accounts in a locked state. Bind each code to one account and region. Limit attempts and expire unused codes after 30 minutes. Let the operator reissue a code after verifying the recipient.
2. On web or Android, verify the code and require a new private password before issuing any staff session. Reject `password` and other common or compromised choices. Store only hashes, invalidate the code and require a fresh sign-in. Apply the same controls in hosted staging.
3. Assign one named custodian per region. On handover or loss of access, verify the replacement through the agency, revoke existing sessions and repeat activation. Keep passwords and codes out of releases, logs, exports and announcements.

The password and reset safeguards draw on [NIST SP 800-63B, section 3.1.1](https://pages.nist.gov/800-63-4/sp800-63b.html) and [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

## What the Administrator can do

| Area | Regional permissions |
| --- | --- |
| Users | Review pending registrations, approve or decline, edit staff details and roles, deactivate, reactivate and delete accounts with confirmation. Include the Director. Preserve existing Director approval access. |
| Passwords and sessions | Change own password, initiate resets for any regional staff account, and sign a user out of all devices. Show the result and time of a reset. Never display a password or hash. |
| Monitor and Archive | Search all regional tasks, view history and files, chat, edit details such as deadlines and instructions, archive, restore and permanently delete archived tasks with confirmation. Keep assignee, region and original dispatcher fixed. |
| Announcements | Send updates to selected active users or everyone in the region, including the Director. Support attachments, expiry, sent history and archiving of the Administrator’s own posts. |
| Workspace | Use the personnel status panel, shared availability, personal calendar, inbox, profile and settings. Private reminders and other users’ inboxes stay private. |
| Developer tools | Under **Settings → Developer tools**, show web revision, Android build and update status, last successful sync, connection health, regional notification delivery counts, and an audit trail. Offer refresh, a test alert to the current device and a redacted diagnostic export. |

Keep Developer tools available on both clients. Exclude raw messages, files, passwords, access tokens, device identifiers, server keys, arbitrary SQL, user impersonation and production deployment controls. The existing [phone test panel](taskflow-app/src/components/PilotPhoneTests.jsx) is for staging. Build the production diagnostics from approved regional data.

### How a password reset works

In **Users → Account → Reset password**, show the target’s ID, role and region. Require the Administrator to confirm their own identity. Send a one-time reset to the account owner’s previously verified channel. For staff without a verified address, use an identity-checked agency handoff. The owner chooses the new password. This prevents a reset from giving the Administrator the Director’s sign-in.

Revoke the target’s TaskFlow sessions and associated alert registrations across web and Android when the reset starts. Suspend the old password, expire or invalidate earlier codes, and require a fresh sign-in after completion. Keep pending and deactivated accounts in their original state. For Google-only accounts, offer TaskFlow session revocation and direct the owner to Google for password recovery. Never create a local password through that flow.

## Implementation order

### 1. Add regional access controls

- Prepare an incremental migration for the fifth role, `Administrator`. Enforce one Administrator per configured region. Keep account creation in a separate, repeatable operation that reports conflicts, skips matching accounts and never overwrites staff or resets passwords on reruns. Reserve the ten names during registration.
- Extend the [workspace policies and actions](supabase/migrations/20261213193644_taskflow_workspace.sql). Derive actor, role and region from the active TaskFlow session. Check the target’s region on every operation, including bulk changes, files and exports. Deny missing or mismatched regions. Apply explicit [Supabase grants and row-level security](https://supabase.com/docs/guides/api/securing-your-api) and keep privileged helpers private.
- Separate permission to monitor and edit from permission to dispatch. Update `staff_read_assignments`, [`can_open` and alert handling](supabase/migrations/20261213133201_taskflow_android.sql), `task-edit` and archive actions. Keep Administrators out of `staff_assign`. Reject changes to ownership fields, fabricated `Dispatched` history and assignment notifications. Continue to allow chat.
- Replace Director-only checks for shared account operations, including the nested Director verification routines. Protect the reserved accounts from changes through ordinary role, profile, deletion and Google sign-in paths. Prevent self-promotion and require independent verification for changes to sign-in addresses or recovery contacts. Warn before removing a region’s last active Director.
- Update registration to allow an active regional Director **or** Administrator to approve. Notify both when present. Make simultaneous approvals produce one status change and one activation notice. Keep the existing approval receipt and explicit sign-in. Extend the [announcement sender check](supabase/migrations/20260101001700_announcements.sql) and validate every recipient.
- Keep an append-only audit log of activation, account changes, resets, announcement publication, task edits, deletions and diagnostic actions. Record actor, region, target, time, action and outcome. Restrict the log to its region and omit secrets.

### 2. Connect sign-in, recovery and the shared interface

Add separate server operations for activation and password resets. Check account status, code expiry and permitted attempts, then consume each code and write the password hash in one transaction. Verify that the existing password trigger hashes the new password only once. Use a versioned sign-in operation for Administrator sessions. Older login paths must never issue one, even after activation. Keep existing staff sign-in compatible.

Add a protected `/administrator` route in [App.jsx](taskflow-app/src/App.jsx). Reuse the [Director workspace](taskflow-app/src/pages/DirectorPage.jsx) with explicit permissions. Open **Users** first and show pending counts. Update the login and approval messages, password confirmation dialogs, navigation, announcement sender list, notification links and guided tour.

Remove every Administrator entry point to Dispatch, including the drawer, shortcuts and tour steps. Exclude Administrator accounts from task recipient lists and enforce that rule on the server. Older clients filter out only Directors, so keep reserved accounts out of legacy dispatch rosters. Verify **Select all** still works. Keep the Android widget limited to personal assignments and clear previous account data on sign-out or account switch.

## Testing before production

Use fabricated accounts and files. The [current pilot](STAGING.md) limits sign-in to Region XIII. Test the full roster in an isolated environment that supports all ten regions and exercise at least two regions on both clients. A Region XIII walkthrough alone cannot establish isolation.

| Check | Required result |
| --- | --- |
| Provisioning and login | Exactly ten Administrators. Both names resolve to the same ID and region on web and Android. Check reruns and ID conflicts. Reject public enrollment, expired or reused codes, sign-in from old clients and access with the starter value alone on hosted builds. |
| Regional isolation | For every account, verify regional access and deny each of the other nine regions. Test requests for users, Director resets, tasks, attachments, announcements, audits and diagnostics. Reject mixed-region batches without partial changes. |
| Assignment boundary | Exercise the interface, direct database API, session actions and an older client. Deny create, bulk dispatch, copy-to-new and reassignment. Verify no task, ownership, dispatch history or alert changes. Confirm Directors and Records still dispatch within their region and Unit Heads within their existing scope. |
| Account management | Register by ID and Google. Approve on Android and sign in on web, then reverse. Test competing approvals, decline, deactivation, reactivation and deletion. Reset a test Director’s password. Verify old sessions, password and codes fail, Google-only accounts stay Google-only and the audit trail identifies the actor. |
| Workspace and tools | Verify edits preserve ownership. Check chat, files, archive, restore, deletion, targeted and region-wide updates, expiry, settings and redacted export. Verify non-Administrators cannot call the new tools. |
| Devices and recovery | Check desktop and mobile browsers, an Android emulator and a physical phone. Test clean install, update over 1.8, cold launch, account switching, 30-minute idle expiry, offline recovery, notification taps, widget cleanup and rollback. |

Extend [the upgrade rehearsal](taskflow-app/qa/upgrade.mjs), [workspace SQL tests](supabase/tests/workspace.sql) and client tests for all five roles. From `taskflow-app` on Node 24, run `npm test`, `npm run test:upgrade`, `npm run build`, `npm run test:browser-push` and `npm run test:download`. Point [the offline checks](taskflow-app/qa/builds.mjs) at the candidate APK instead of the hard-coded 1.8 folder. Run the OAuth and tour checks with `--release-offline` and the Android device tests.

**Release gate** — Record results against the candidate revision and signed APK checksum. Require all checks above to pass, zero unauthorized changes or cross-region disclosures, and a successful recovery rehearsal on a sanitized copy. Record physical device results separately from simulations.

## Production rollout after testing

Both clients need an update because the new screens and role checks ship in the React bundle. The proposed release is **TaskFlow 1.9**, following [1.8, Android build 9](CHANGELOG.md). Confirm the latest published versions before assigning release numbers.

1. **Prepare the backend.** Compare the [compatibility inventory](supabase/tests/release-compatibility.sql) with the live schema, verify backups and check all ten IDs for conflicts. Follow the [production migration rules](supabase/README.md). Apply only the reviewed incremental migration, initially with Administrator access disabled. Keep staging SQL and test accounts out of production. Smoke-test existing staff workflows.
2. **Deploy the web app.** Release the tested build to Vercel, record its revision, refresh cached clients and verify sign-in and dispatch for existing roles. A web deployment is sufficient for browsers, including mobile browsers.
3. **Publish Android.** Use version name `1.9` and code `10` if still available, otherwise the next unused higher code. Follow the [signed release procedure](taskflow-app/ANDROID.md). Verify the package, existing signing certificate, production target, checksum and in-place upgrade before publishing. Check `/android`, the QR download and Settings update. Require the new client for Administrator sign-in. Keep compatible staff versions working.
4. **Activate in stages.** Provision the ten locked accounts. Start with Region XIII, verify activation, both sign-ins, the regional roster, audit entries and absence of Dispatch. Use controlled accounts for live checks. Enable the other nine regions in batches and confirm each custodian can sign in. Record versions, checksums, regional sign-off and recovery steps in the changelog.
5. **Monitor and recover.** Watch login failures, approvals, resets, denied actions and existing staff dispatch for 24 hours. On any isolation or assignment failure, stop activation, disable Administrator access server-side, revoke affected sessions and invalidate outstanding codes. Restore the previous web deployment and unpublish the affected APK. Installed devices need a corrected build with a higher code and the same signer. Preserve staff records, audit history and password changes. Rehearse any database correction before applying it.

**Completion criteria** — All ten custodians have verified access on web and Android. Their actions stay in their region, assignment attempts fail, and existing staff can still dispatch and complete work within their current permissions.
