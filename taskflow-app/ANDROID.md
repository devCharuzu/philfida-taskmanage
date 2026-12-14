# TaskFlow Android integration

The Android project bundles this React app from `dist`. The debug ID is
`ph.gov.philfida.taskflow.staging`. The production ID is
`ph.gov.philfida.taskflow`. Each has its own registration in PhilFIDA TaskFlow.
The web dashboard and Android app use the same Supabase project within each environment.

## Production 1.9.4 · build 14

Open [Get TaskFlow for Android](https://caraga-tms.vercel.app/android) in the
phone browser or scan the QR code on the page. Download the APK without signing
in and install it separately from the pilot. Open TaskFlow and sign in or choose
**Create an account**. New accounts require Director approval. Choose task and
chat alerts in Settings. The app link for Google sign-in is
`https://caraga-tms.vercel.app/android/callback`. Check the fingerprint at
[Android App Links](https://caraga-tms.vercel.app/.well-known/assetlinks.json).

### Getting updates

On 1.9.2, the bell shows instructions. Choose **My profile → Settings → Update TaskFlow** to start the transfer. The older bell can only mark an informational message read. On 1.9.3, the existing prompt or Settings can start the download. Both versions fetch the latest signed build directly. Keep the production app installed to upgrade in place. If an old transfer has stalled, use the [direct TaskFlow download](https://caraga-tms.vercel.app/android/download).

On 1.9.4, open the notification bell and select **Update TaskFlow**. The website shows **Download APK** in the bell. Release notices participate in search, unread counts, Mark all read and Clear. To find a cleared update, go to **My profile → Settings → App**. No banner or in-app update dialog appears on this build.

TaskFlow checks at launch, resume, reconnect and every 30 minutes while visible. Android schedules an hourly check subject to connectivity and battery restrictions. Enable **Settings → Alerts → App update alerts** for phone notifications. These work independently of staff sign-in and task or chat alerts. The bell works without phone notification permission.

Tap the notification to review, or choose its **Update** action to start downloading the advertised version. The in-app **Update TaskFlow** button starts the same transfer. Leave the screen and return to Settings to check progress. After file size and SHA-256 verification, tap **Install update**. If Android asks for permission to install from TaskFlow, allow it and tap **Install update** again. Confirm **Update** in the Android installer. **Open Downloads** is also available after verification. Check connectivity and storage before using **Retry download**.

To exercise the old interface, extract the signed 1.9.2 assets under `.cache/check-1.9.2/`, keep the target APK under `.cache/production-builds/` and run `EXPECT_VERSION=1.9.4 node qa/legacy-update.mjs --release-offline`. Add `--public-apk` to check live public metadata and bytes. Login and inbox data stay synthetic. The bridge is simulated in Chrome.

To test the signed bundle, run `node qa/android-update.mjs --release-offline` after extracting the APK assets. The test simulates interruption, retry and returning to Settings. For the actual network check, run the debug instrumentation suite on an isolated Android emulator with `-e updateCode <published-code> -e updateBytes <size> -e updateHash <sha256>` passed to `adb shell am instrument -w`. The opt-in test downloads the public release into Downloads without a staff session.

### Profile and Settings

Select your photo or initials, then **Settings** or **Edit details**. Settings is a workspace page with its own URL for each role. On Android, choose **Details**, **Alerts**, **App**, **Tour** or **Tools** (Administrator only). On desktop these appear in the sidebar. The arrow returns to My profile.

Edit your name and designation under **Personal details**. Only a Director can change their own office. Google manages email and password for Google sign-in. Manual accounts can change email or expand **Change password**. Both changes require signing in again. Choose **Save changes** before leaving.

### Suggestions and bug reports

Tap **Suggest** on Android or **Suggestions** on the web. Choose **Suggestion** or **Report a bug**, fill in Title and Subject, and optionally attach up to five PNG, JPG or WebP screenshots of up to 5 MB each. Images are resized to at most 2,560 pixels on the long side and saved as JPEGs. The signed-in account identifies the sender. No email is required. **My reports** shows the latest status.

Administrators use **Inbox** on Android or **Suggestion inbox** on the web to open reports, view screenshots and choose **Open**, **In review** or **Resolved**. The badge counts open reports in the administrator’s region. Run `node qa/suggestions.mjs --release-offline` to check all roles on both built clients.

Expand your own suggestion or bug report, choose **Delete report**, then **Delete permanently**. This removes it and its screenshots from both your reports and the regional inbox. Choose **Cancel** to keep it.

### Task notifications and Wellness Leave

Tap a task notification to go to its highlighted assignment in **My tasks** or **Monitor**. Use **See more** to read longer instructions, **Back to notifications** to return to the inbox or **×** to collapse the assignment. Chat alerts open the conversation. The bell shows five entries at a time. Tap **See more** to reveal the next five.

Choose **Wellness Leave** in **My profile → Schedule Leave**, **Edit availability**, or **Calendar → Add New → Leave**. Run `node qa/task-notifications.mjs --release-offline` to check navigation and leave options in both clients.

### Regional access and profile photos

All five roles can use **My profile → Add photo**. Select a JPG, PNG or WebP up to 10 MB, check the square preview, then choose **Save photo**. The app stores a resized portrait. Use **Change photo** or **Remove** to replace or remove it.

For the regional Administrator, install 1.9.4 and follow [first sign-in](../supabase/operations/REGIONAL-ACCESS.md). Select **Show passwords** during activation or recovery to reveal both entries. Existing staff can update in place. Run `node qa/administrator.mjs --release-offline` with both built clients to check the editor and upload limits against synthetic accounts.

### Home screen widget

In **My profile → Settings → App → Home screen widget**, enable **Show my tasks**.
Tap **Add to home screen** and confirm placement. If the launcher does not
offer placement, long-press an empty area of the home screen and open
**Widgets → TaskFlow**. Drag the widget into place and resize as needed.

The widget shows an open count and cycles every eight seconds through up to
five assigned or received tasks. The nearest deadlines come first. Tap the
arrow to refresh or the bar to open TaskFlow. Anyone looking at this home
screen can see the titles and deadlines. Turn off **Show my tasks** or
sign out to clear them. Remove the widget from the launcher to free the space.

The app requests an update after changes to the employee’s open assignments.
Android schedules network updates at approximately 15-minute intervals
and may defer updates and idle cleanup. The widget verifies the current
session and never extends the 30-minute inactivity limit. It uses the app's
encrypted credentials and only retains an account hash and cutoff in its
own preferences. The launcher holds the current display.

After an Android debug build, run `./gradlew :app:connectedDebugAndroidTest`
in `android/` on a test device. The optional launcher preview test accepts
`-Pandroid.testInstrumentationRunnerArguments.widgetPreview=rotate` with a
staging widget already pinned on an isolated emulator. Use `clear` to remove
the sample display. Check refresh, account changes and sign-out against a
disposable staging account.

### Signing and verification

On the signing Mac the protected keystore is in the user's Application Support
directory under TaskFlow Production. Keychain service `ph.gov.philfida.taskflow.release`
uses account `taskflow`. Keep recovery copies under agency control and retain
the original signing identity. Store the production Firebase client file at
`android/app/src/release/google-services.json`. The debug file stays at
`android/app/google-services.json`.

After building both clients, extract `assets/public/*` from the signed APK to
`.cache/check-1.9.4/`. Run `node qa/oauth.mjs --release-offline` to simulate web,
cold and warm Google returns. Verify sign-in and locked-screen notifications
on an approved phone before treating delivery timing as measured.

Run `node qa/tour.mjs --release-offline` to check the spotlights, tab
navigation and tour preferences in both bundles with synthetic staff.
Set `QA_SCREENSHOTS=1` for snapshots in `.cache/tour-checks/`. The tour is
available under **My profile → Settings → Workspace tour**. Rebuild launcher
and splash assets with `node scripts/app-icons.mjs` after changing the vector.
Verify the new APK against the previous signed build before publishing.

For a first-time setup, follow the [step-by-step Firebase tutorial](../FIREBASE_ANDROID_TUTORIAL.md) to register the test app, verify the configuration and send a locked-phone alert.

## Staging Google sign-in

[Caraga TMS](https://caraga-tms.vercel.app/) is the main web application. The
1.5 staging app and local web build use the same React login and isolated
`taskflow-staging` project. Google was enabled on 14 December 2026.
Reload the login page or reopen the updated app. Select **Continue with Google**,
**Region XIII** and **Continue to Google**. Use a dedicated test identity with
fictional work data. Keep production Auth settings unchanged.

### Verify the existing staging configuration

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients?project=philfida-taskflow)
   use a Web application client for TaskFlow Staging. Use the JavaScript
   origin `http://127.0.0.1:4176` and register the Supabase callback
   `https://xlznbtxjbnythugldcpc.supabase.co/auth/v1/callback`.
   Configure the test audience and test Google accounts. Follow the
   [Google provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
2. In [staging URL Configuration](https://supabase.com/dashboard/project/xlznbtxjbnythugldcpc/auth/url-configuration),
   allow the exact web return `http://127.0.0.1:4176/` and Android test return
   `ph.gov.philfida.taskflow.staging://auth/android/callback`.
   The custom scheme is confined to debug builds. The production APK requires
   a verified HTTPS App Link at `https://caraga-tms.vercel.app/android/callback`.
3. Check Google in [staging Auth providers](https://supabase.com/dashboard/project/xlznbtxjbnythugldcpc/auth/providers).
   Keep the client secret in provider settings and out of the app. Run
   `npm run test:staging-google` in `taskflow-app` with Node 24. This checks the
   hosted provider, shared client and callback. It simulates a denial for
   each return address without contacting Google or using an account.
4. With a new test Google account, confirm the pending notice and no dashboard.
   Approve it in **Director → Users → Pending**. Sign in again on both clients
   and check one shared assignment. Repeat for an approved test employee whose
   email matches the verified test identity. Ensure the original employee ID,
   role and assignment history remain intact. Check browser dismissal, an expired
   return, cold launch, deactivation, logout and a switch to another account.
   Keep results separate from the simulated checks in [the handoff](../STAGING.md).

## Test Firebase before staging

With the build tools in staging step 1 and the staging Android configuration file,
run `npm run android:firebase-test` from `taskflow-app`. Follow the
[one-phone test](../FIREBASE_ANDROID_TUTORIAL.md#5a-send-a-test-to-one-phone)
using `android/app/build/outputs/apk/firebase-test/taskflow-firebase-test.apk`.
This separate debug build uses the same staging package ID and the same push plugin.
It builds in a temporary directory without the website, staff sign-in, Supabase
or a delivery worker. Remove it from the test phone before installing the full
staging app. Keep the test token private.

### Device test result

On 13 December 2026, the tester confirmed that one Android phone received a
Firebase Console test notification in **TaskFlow Test** (`ph.gov.philfida.taskflow.staging`).
This verifies delivery to that phone. The phone's lock state, delivery time and tap
behavior were not reported. Count this separately from the task and chat pilot.

On 14 December 2026, the tester confirmed a **TaskFlow Staging** test alert
was visible on the Android lock screen. At 00:31 Philippine time, the staging
queue showed that Firebase had also accepted one task alert and two chat
alerts on the first attempt. No alerts were waiting. The longest interval
from queue entry to Firebase acceptance for these three alerts was 5.1 seconds.

Confirm visibility and tap behavior separately for each type. **You have a task
update.** should open the assigned task. **You have a new message.** should open
the matching conversation. Check that the lock screen omits staff names,
task titles and message content. Count only observed deliveries in the pilot.
See [the staging prerequisites](../FIREBASE_ANDROID_TUTORIAL.md#5b-prepare-the-taskflow-test-environment).

## Local website and staging APK

The Android pilot uses a local website on the Mac and the separate hosted
`taskflow-staging` database. Both clients need internet access. The phone contacts
staging directly. It does not need the Mac's address.

1. Open [the local staging website](http://127.0.0.1:4176/) on the Mac.
   To restart it, run `npm run pilot:local` in `taskflow-app`. This builds into
   `.cache/pilot-web` and listens only on the Mac's loopback address.
2. On this Mac, open the private test account file with Finder's **⌘ Shift G**.
   Enter `~/Library/Application Support/TaskFlow Staging/` and open
   `test-accounts.txt`. Use the Director account on the Mac. Dismiss the
   schedules panel with **Done**.
3. If you already have **TaskFlow Staging**, open
   `android/app/build/outputs/apk/pilot/taskflow-pilot.apk` on the phone and
   choose **Update**. Keep the existing installation and alert settings.
   Only uninstall the earlier **TaskFlow Test** demo if that is still installed.
   To rebuild this version with the Android prerequisites below, use
   `TASKFLOW_VERSION_CODE=6 TASKFLOW_VERSION_NAME=1.5 npm run android:pilot`.
   Check for **TaskFlow Staging** and sign in as the Employee if prompted.
4. Check **My tasks** for **Check the staging inbox** and open its chat.
   This sample task was already accepted during testing. Use **Dispatch** on
   the Mac to assign a new task to **Test Employee**. Allow about 15 seconds
   for refresh, accept it on the phone and check its status on the Mac.
5. On the phone, open **My profile → Settings → Alerts → Android alerts**. Enable
   **Tasks** and **Chat**, grant permission and wait for **Phone registered in staging.**
   You do not need to copy the token. Tap **Send a test alert**. On the Mac, open **Director → Monitor →
   Phone tests** to verify the sender and record real task and chat observations.

The staging pilot includes all four roles, administration, announcements,
archives, private reminders and shared availability. See [staging results](../STAGING.md). It uses
fictional Region XIII accounts only. Tap a task in the bell to open its details
or a chat to open that conversation. Use **Photos** in Dispatch or chat to
preview and remove images before sending. The paperclip still accepts documents.
The private `taskflow-files` bucket limits new uploads to the signed-in staff
member's own folder. Other participants can request temporary links for files
referenced by a task or chat they can read. Use fictional test files only.

Employee ID registration is available from **Create an account**. New accounts
require approval from a Director or regional Administrator. Closed-browser web push and release hosting
require separate configuration. The pilot uses 15-second polling because the REST session header is unavailable
to Realtime. The [hosted Supabase sender](../supabase/staging/SENDER.md)
runs independently of both clients. Keep the local sender stopped unless
performing the documented fallback. Record physical checks under **Monitor →
Phone tests → Device checks** and export the anonymous report. Count only normal
connected task and chat alerts in the delivery sample.

### Staging database record

See [the staging ledger](../STAGING.md) for the hosted migration versions.
[The staging builder](../supabase/staging/baseline.mjs) combines the 20 base
migrations with six pilot patches for a new, empty project. Apply the shared enrollment migration and then the pilot access patch separately
for the 1.4 client. Apply the shared Web Push migration for 1.5.
The two hosted sender migrations are specific to the existing pilot.
Keep this history separate from production migrations. Do not replay the
baseline or run a database reset against this project. The
[Android tests](../supabase/tests/android.sql) and [pilot tests](../supabase/staging/verify.sql)
use temporary data and roll back. Run them on an idle test database.

The local pilot reads only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
from the ignored file `.env.taskflow-pilot.local`. The regular web app still
uses its own settings. The following instructions cover a separate full setup.

## Staging setup

1. Use Node 24, JDK 21, the Android 36 platform and Build Tools 35.0.0. Set
   `JAVA_HOME` and `ANDROID_HOME`. Run `npm ci` in `taskflow-app`.
2. Start with an isolated project and fabricated staff records. Apply the repository
   migrations through `20261213184947_taskflow_web_push.sql` and run
   `supabase/tests/android.sql` and `supabase/tests/web-push.sql` from the repository root against that test database.
   The test rolls back its fixtures. Keep `taskflow_private` outside the exposed
   Data API schemas. The existing Supabase Auth and Storage schemas are required.
3. Deploy the matching frontend and API to the staging host. Login and delivery
   depend on the new RPCs. Older clients cannot insert task and chat alerts
   after the new policies take effect. Schedule the web cutover together with the
   migration and require users to sign in again. Never reset a live database.
4. In `taskflow-app/.env.android-staging.local`, explicitly set the following public
   values for the staging project. Vite otherwise inherits the web environment.
   Use `.env.android-production.local` for a separately reviewed release.

   ```dotenv
   VITE_TASKFLOW_ORIGIN=https://YOUR-APPROVED-HOST
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   ```

5. Use the matching Firebase client file in the path shown above.
   The debug build can compile without
   this file and will show that Android push is unavailable. Keep server credentials
   and private signing material outside the source tree and out of Vite variables.
6. Run `npm run android:debug`. The output is
   `android/app/build/outputs/apk/debug/app-debug.apk`. For Android Studio, run
   `npm run android:sync` before opening `android/`. Use a consistent debug
   certificate across staging updates. Web deployments do not update installed APKs.
7. Enable Google OAuth in Supabase. Allowlist the exact URL
   `https://YOUR-APPROVED-HOST/android/callback` and keep the existing web redirect.
   Set server variables `TASKFLOW_ANDROID_ENV=staging` and `TASKFLOW_CERT_SHA256`
   to the staging APK certificate fingerprint in colon-separated hex. Verify
   `/.well-known/assetlinks.json` on that host returns the right JSON without a
   redirect. Use the production fingerprint and `TASKFLOW_ANDROID_ENV=production`
   on the official host. Test a fresh launch and a warm return with Google.

## Server and alerts

Production Vercel uses `TASKFLOW_ANDROID_ENV=production`, `TASKFLOW_SERVICES=edge`,
`SUPABASE_URL`, the project's public anon JWT as `TASKFLOW_GATEWAY_JWT`,
`TASKFLOW_CERT_SHA256`, the existing Vite Supabase settings and
`VITE_VAPID_PUBLIC_KEY`. Deploy `taskflow-services` and `taskflow-sender` to
the live Supabase project with JWT verification enabled. Supabase holds
`TASKFLOW_FCM_JSON`, `TASKFLOW_VAPID_PUBLIC` and `TASKFLOW_VAPID_PRIVATE`.
TaskFlow streams the latest published APK. The storage signature stays on the server and expires after 60 seconds. Push requests still require staff authorization.
The scheduled sender consumes a one-use proof and only processes queued events.
See [database operations](../supabase/README.md) for validation and scheduling.

Browser subscriptions are refreshed during sign-in.
Legacy subscriptions remain inactive until renewed. Delivery expires with
the staff session. The local pilot intentionally omits VAPID configuration.
Use `npm run test:browser-push` for a simulated event with no TaskFlow tab open.

Keep the standalone worker and the Vercel cron endpoint disabled on production.
Use only one delivery runner per environment.

In My profile → Settings → Alerts, enable Tasks or Chat, grant notification permission, then
send a test alert and lock the phone. Check the real task and chat journeys too.
The inbox remains available if permission is denied. A new session is required
after 30 minutes of inactivity. Enrollment expires with the session. Explicit
logout clears notifications and queues revocation if offline. A previously
accepted message can still arrive until its short delivery TTL expires. Its
contents are generic and the destination requires a verified session. For a lost
phone, use **Revoke alerts and sign out other devices** from another session.

The private queue leases batches of 40, retries up to five attempts, and removes
invalid device tokens. Delivery acceptance is separate from seeing an alert.
Record observed delivery times and duplicates on pilot devices. The same event
tag replaces a repeated tray entry, but a crash between FCM acceptance and the
database acknowledgement can still cause a retry.

## Production gate

Review production schema drift as described in [the database notes](../supabase/README.md).
Existing staff credentials still need a migration from legacy password verification.
The reconstructed legacy schema has broad access policies on core data and files.
The new session checks protect the added operations. They do not complete a
system-wide authorization migration. Resolve those risks and test authorization
before using real staff data. Review any older SQL routines that accept
caller-provided staff IDs and rotate legacy credentials as part of that migration.

Run the staff pilot from the Android plan across Director, Records, Unit Head and
Unit Personnel. Cover both login methods, shared phones, denied permission,
network loss, reconnect, lost-device revocation, locked and force-stopped phones,
accessibility, keyboard, file selection and in-place upgrades. Check at least
40 controlled task and chat alerts. Require at least 95% visible within 60 seconds
on connected eligible devices and zero duplicate or wrong-account disclosures.
Do not count server acknowledgements as observed delivery.

## Verify an update without publishing

Set `ANDROID_BUILD_TOOLS` to the directory containing `aapt` and `apksigner`.
Run from `taskflow-app` with JDK 21 and `unzip` available.

```sh
npm run android:verify -- --staging .cache/staging-builds/TaskFlow-Staging-1.5.apk .cache/staging-builds/TaskFlow-Staging-1.4.apk
```

For an approved release candidate use `npm run android:verify -- --production`
with `TASKFLOW_CERT_SHA256` in colon-separated hex. Optionally pass the new
and previous APK paths in that order. This local check reads the APK and
never publishes. It cannot confirm a physical upgrade or HTTPS domain ownership.
Run `npm run test:download` for a local browser walkthrough using simulated APIs.

## Approved releases

Keep the agency signing key in protected storage with a recovery copy. Configure
`TASKFLOW_KEYSTORE` (absolute path), `TASKFLOW_KEY_ALIAS`, `TASKFLOW_STORE_PASSWORD`,
`TASKFLOW_KEY_PASSWORD`, `TASKFLOW_VERSION_CODE` and `TASKFLOW_VERSION_NAME` for
the release job. Increase the version code on every release. Use the production
Firebase client configuration. Run `npm test`, `npm run build` and
`npm run android:release`. Verify the resulting APK on an approved device.

Only after release approval, set `TASKFLOW_ANDROID_ENV=production` and supply the server credentials, `ANDROID_BUILD_TOOLS`
(the directory containing apksigner and aapt), `TASKFLOW_CERT_SHA256`,
`TASKFLOW_MINIMUM_CODE` and `TASKFLOW_RELEASE_NOTES` including the approved
support contact. Run `npm run android:publish` to verify the package and signer,
upload an immutable APK to the private `taskflow-releases` bucket, read it back, verify its digest and publish
its version, size and SHA-256. No publishing runs during a normal build.

The public download page is `/android`. The QR code contains the permanent
`/android/download` URL. A successful request returns the file directly with range support.
If no release is available the QR link returns to the Android page. A pinned
version that has been replaced returns HTTP 409 so a partial file cannot be
combined with a different build. The public API omits release
notes. Settings offers a download or update when a published APK exists. To withdraw a
release set its `android_releases.published` flag to false. Keep the web app
available and ship a fix with a higher version code and the same certificate.
