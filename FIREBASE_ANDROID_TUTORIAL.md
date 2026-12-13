# Set up Firebase alerts for TaskFlow on Android

**Start with steps 1–5 on your Mac.** These connect the Android test app to a Firebase project. Use [step 5A](#5a-send-a-test-to-one-phone) to verify delivery before the staging server is ready. Steps 6–8 cover the server, a new APK and a locked-phone test.

TaskFlow uses Firebase Cloud Messaging (FCM) for Android alerts. Supabase continues to handle sign-in and data. You can leave Firebase Authentication, Firestore, Realtime Database, Hosting and Storage alone.

## 1. Open or create the Firebase project

1. Open the [Firebase Console](https://console.firebase.google.com/) and sign in with the Google account authorized to manage TaskFlow.
2. If you already created **PhilFIDA TaskFlow** for testing, open it and go to step 2. If it is a live project, use a separate staging project.
3. Otherwise choose **Create a project** or **Add project**. Enter `PhilFIDA TaskFlow Staging` as the project name.
4. Review the generated **Project ID** and write it down. You will use it to select the same project in Google Cloud.
5. Continue through the setup screens. You can leave Gemini and Google Analytics off for this basic alert test. Firebase delivery reporting requires Analytics.
6. Click **Create project**, wait for setup to finish, then click **Continue**.

**Checkpoint** — You should see **Project Overview** with the correct project name. [Firebase project setup](https://firebase.google.com/docs/android/setup)

## 2. Register the Android test app

1. On **Project Overview**, click the **Android** robot icon. If the project already has an app, choose **Add app → Android**.
2. Fill in the registration form using these values.

   | Firebase field | What to enter |
   | --- | --- |
   | Android package name | `ph.gov.philfida.taskflow.staging` |
   | App nickname | `TaskFlow Android Staging` |
   | Debug signing certificate SHA-1, if shown | Leave blank for this FCM test |

3. Check the **.staging** ending before clicking **Register app**. The package name is case-sensitive and fixed after registration. If you entered the wrong one, add another Android app with the correct name.
4. If this exact app is already registered, open **⚙ Project settings → General → Your apps** and select it.

The [Android build configuration](taskflow-app/android/app/build.gradle) adds `.staging` for debug builds. The shorter `ph.gov.philfida.taskflow` is reserved for a future approved production build. [Firebase Android registration](https://firebase.google.com/docs/android/setup#register-app)

## 3. Download the Android configuration file

1. Click **Download google-services.json**. You can download it again from **Project settings → General → Your apps**.
2. In Finder, open **Downloads**. Check the complete filename using **Get Info → Name & Extension**. It must be exactly `google-services.json`. Remove suffixes such as ` (1)` or `.txt` if Finder added them.
3. Open another Finder window and press **⌘ Shift G**. Paste this folder path and press Return.

   ```text
   ~/Projects/philfida-taskmanage/taskflow-app/android/app/
   ```

4. Move the downloaded file into this folder. It belongs beside `build.gradle`. If another file already exists there, confirm which environment it belongs to before replacing it.
5. In the Firebase wizard, click **Next** through the SDK instructions and then **Continue to console**. TaskFlow already includes the Gradle plugin and Capacitor push integration. You can skip the sample code.

**Checkpoint** — Finder should show both files at the same level.

```text
taskflow-app/
└── android/
    └── app/
        ├── build.gradle
        └── google-services.json
```

Only the Android configuration belongs here. A JSON file containing a `private_key` is a server credential. Keep it outside the repository and never share it in chat. [Firebase configuration files](https://firebase.google.com/docs/android/setup#add-config-file)

## 4. Verify the file on your Mac

Open **Terminal**, paste the entire block below and press Return. This local check reads the file and displays only the package check and project ID.

```bash
cd ~/Projects/philfida-taskmanage/taskflow-app
node <<'NODE'
const fs = require('node:fs')
const path = 'android/app/google-services.json'
const expected = 'ph.gov.philfida.taskflow.staging'
if (!fs.existsSync(path)) {
  console.error('File missing. Check the folder and filename in step 3.')
  process.exit(1)
}
let data
try { data = JSON.parse(fs.readFileSync(path, 'utf8')) }
catch {
  console.error('Invalid JSON. Download the Android configuration again.')
  process.exit(1)
}
if (data?.private_key || data?.type === 'service_account') {
  console.error('STOP. Remove the private server key from the app folder.')
  process.exit(1)
}
const matches = Array.isArray(data?.client) && data.client.some(
  item => item?.client_info?.android_client_info?.package_name === expected
)
if (!matches || !data?.project_info?.project_id) {
  console.error('Wrong configuration. Download the file for ' + expected)
  process.exit(1)
}
console.log('PASS — ' + expected)
console.log('Firebase project ID — ' + data.project_info.project_id)
NODE
```

**Checkpoint** — Look for `PASS — ph.gov.philfida.taskflow.staging`. Compare the printed project ID with step 1. If they differ, download the file from the correct project. A pass confirms the configuration matches the package. You still need to test delivery.

## 5. Check the Cloud Messaging API

1. In Firebase, open **⚙ Project settings → Cloud Messaging**.
2. Find **Firebase Cloud Messaging API (V1)**. If it says **Enabled**, this step is complete.
3. If disabled, open the [Firebase Cloud Messaging API in Google Cloud](https://console.cloud.google.com/apis/library/fcm.googleapis.com). Check the project selector against the project ID from step 4.
4. Click **Enable**. If the page shows **Manage**, the API is already enabled. If you lack access, ask the project administrator to enable it for that project.
5. Return to Firebase and refresh the Cloud Messaging tab. The legacy messaging API and Web Push certificates are unnecessary for this Android setup.

**Checkpoint** — The Console setup is complete. You can test on one phone without a staging server or service-account key. [FCM HTTP v1 setup](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk)

## 5A. Send a test to one phone

Use **TaskFlow Test** on a test phone with Google Play services and an internet connection. It shares the staging package name. Use a phone without an existing TaskFlow staging installation, since installing this APK could replace it. No staff account is required.

### On your Mac

1. In Finder press **⌘ Shift G**, paste this path and press Return.

   ```text
   ~/Projects/philfida-taskmanage/taskflow-app/android/app/build/outputs/apk/firebase-test/
   ```

2. Find **taskflow-firebase-test.apk**. Transfer it to your approved test phone using your usual private file transfer method. If you need to rebuild it, complete [Android build prerequisites](taskflow-app/ANDROID.md#staging-setup) step 1 and run `npm run android:firebase-test` from `taskflow-app`.

### On your phone

3. Open the APK and install **TaskFlow Test**. Follow your organization's Android installation policy. If installation is blocked, use an approved test device.
4. Open **TaskFlow Test**. Check that the Firebase project ID at the bottom matches step 4 above.
5. Tap **Enable test alerts** and choose **Allow** if Android asks. Wait for **Phone registered** and tap **Copy device token**. If a text box appears, touch and hold the selected text and choose **Copy**.
6. Press Home. Leave the app running in the background. You can open Firebase Console in your phone's browser to paste the token directly, or use a private clipboard between your own devices. Keep the token out of chat, email, screenshots and logs.

### In Firebase Console

7. Open the same project in [Firebase Console](https://console.firebase.google.com/). Choose **DevOps & Engagement → Messaging**. On a small screen, use the browser's desktop site option if needed.
8. For the first notification choose **Create your first campaign → Firebase Notification messages → Create**. If campaigns already exist, choose **Campaigns → New campaign → Notifications**.
9. Enter `TaskFlow test` for the notification title and `Firebase reached this phone.` for the text. Select **Send test message** on the right. Leave the campaign unpublished.
10. Paste the copied token in **Add a Firebase Installation ID or FCM registration token**. Add it using **+** if shown. Select only this phone and click **Test**. If using a computer, lock the phone before clicking **Test**.
11. Check the notification shade for **TaskFlow test**. Tap the notification to reopen the app. If it arrived while the app was open, send another test while it is in the background. [Firebase's Android test procedure](https://firebase.google.com/docs/cloud-messaging/android/get-started)

**Pass condition** — You saw the notification on this phone. **Phone registered** alone only confirms that Firebase issued the token. No TaskFlow website or worker was involved. Remove the test app after the check and clear the copied token from your clipboard. You can stop here until the separate staging environment exists.

## 5B. Prepare the TaskFlow test environment

**The local pilot is ready on this Mac.** Follow the [phone and Mac test](taskflow-app/ANDROID.md#local-website-and-staging-apk)
to try a real assignment, read its chat and register the phone. The test
accounts and database already exist. Use the [hosted staging sender](supabase/staging/SENDER.md). Keep the Mac fallback stopped. The steps below describe a new full environment.

After the phone receives the Console notification, keep the existing Firebase staging registration and `google-services.json`. You can uninstall **TaskFlow Test** and clear the copied token. The full app registers its own token after sign-in.

1. Use a separate Supabase project for testing. A suggested name is `taskflow-staging`. Leave the main `TASK_FIDA` project and its data untouched.
2. In the empty test project, follow [Android staging setup](taskflow-app/ANDROID.md#staging-setup) for the database migrations and [database checks](supabase/tests/android.sql). Use fictional director and employee accounts. The database checks roll back their temporary accounts.
3. Run a separate HTTPS copy of the TaskFlow website and API against that same test project. Confirm both test accounts can sign in. Check that the Android build settings name the test website and test database explicitly. This checkout's default web settings point at the main database.

**Checkpoint** — Before setting up the sender, identify the staging website URL and Supabase project name. Keep all credentials out of chat. The [device test record](taskflow-app/ANDROID.md#device-test-result) describes which checks still need the full app.

## 5C. Connect the local notification sender

**Fallback only.** The staging project now runs the sender in Supabase.
Check [hosted delivery and rollback](supabase/staging/SENDER.md) before starting
a local sender. The local Mac website remains available independently.

### Keep the phone signed in

1. Open **TaskFlow Staging** and sign in as **STAGE-EMP**. Use the Director account on the Mac.
2. In **My profile → Settings → Android alerts**, turn on **Tasks** and **Chat**. Allow notifications when prompted and wait for **Phone registered in staging.**
3. Stay signed in. Signing out removes the phone registration. After a sign-out, enable both switches again. If the app locks after 30 minutes of inactivity, sign back in and check the settings again. If both switches are on but no registration appears, switch both off and then enable them one at a time, waiting for each status.

### Give Firebase permission to send

The previous Console test verified that the phone could receive a message. The Mac needs its own sender identity. The Android file `google-services.json` cannot authorize sends.

1. Open [Google Cloud service accounts for philfida-taskflow](https://console.cloud.google.com/iam-admin/serviceaccounts?project=philfida-taskflow). Confirm the project name. Use an approved dedicated account such as `taskflow-fcm-staging`. If needed and authorized, choose **Create service account**, enter the name and select **Create and continue**.
2. Grant the dedicated account **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`) on this project. Complete the wizard. [Google Cloud messaging roles](https://docs.cloud.google.com/iam/docs/roles-permissions/firebasecloudmessaging)
3. If your administrator has provided [Google Application Default Credentials](https://firebase.google.com/docs/cloud-messaging/auth-server) with permission to send for this project, you can use them and skip the JSON download. Otherwise, only if your organization permits a key, choose that service account → **Keys → Add key → Create new key → JSON → Create**. Respect any restriction on key creation. [Google key guidance](https://docs.cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys)
4. In Finder, press **⌘ Shift G** and open this private folder.

   ```text
   ~/Library/Application Support/TaskFlow Staging/
   ```

5. If using a key, move the downloaded file here and rename it exactly `firebase-sender.json`. Check the extension in **Get Info**. Remove any extra copy from Downloads. Keep it out of the repository, the APK and chat. The launcher uses this file first when it exists.

### Start the sender on your Mac

1. Open [taskflow-staging → Settings → API Keys](https://supabase.com/dashboard/project/xlznbtxjbnythugldcpc/settings/api-keys). Check that the project ID is `xlznbtxjbnythugldcpc`. Never use a key from `TASK_FIDA`. Under **Secret keys** use a dedicated staging key or, if authorized, create one for the local sender. A secret key begins with `sb_secret_` and has elevated access. [Supabase API key guidance](https://supabase.com/docs/guides/getting-started/api-keys)
2. In the same private Finder folder, double-click **Start staging sender.command**. You can also open Terminal and run the following from the project.

   ```bash
   cd ~/Projects/philfida-taskmanage/taskflow-app
   npm run pilot:sender
   ```

3. The launcher first runs a Firebase validation without delivering a notification. After **Firebase validation passed**, copy the staging secret key into the hidden **Terminal prompt** and press Return. No characters should appear while pasting. Clear the clipboard afterward. The sender keeps the secret in memory until it stops. Never paste a secret into a shell command, this guide, chat or a browser form outside the provider's own dashboard.
4. Wait for **Staging server access verified** and **Sender running**. The sender processes eligible staging notifications, including queued ones, every ten seconds. Keep this Terminal open and the Mac awake. To check both services without processing the queue, run `npm run pilot:sender -- --check` instead.
5. On the Employee phone, tap **Send a test alert** once and lock the screen. If the app reports a recent test, wait 30 seconds before trying again. The staging build always shows a queue message because it cannot see whether the sender is running.
6. Check the phone for **TaskFlow alerts are working.** A Terminal message saying Firebase accepted a send confirms the handoff only. Verify the notification on the phone, then test a new assignment and a chat from the Director account. Leave the phone app in the background so the inbox does not mark an alert as read before delivery.
7. Press **Control-C** in the sender Terminal to stop the worker. The local website runs separately. At the end of the pilot, revoke any dedicated temporary credentials according to your administrator's process.

## 6. Configure the sender on the staging server

**For the server administrator.** The [TaskFlow worker](taskflow-app/server/delivery.js) sends alerts through Firebase Admin. Its credentials are separate from the Android file.

1. Open [Google Cloud Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) and select the same staging project. If there is already a dedicated sender for this project, verify its permissions and reuse it.
2. Otherwise select **Create service account**, enter `taskflow-fcm-staging`, and click **Create and continue**.
3. Grant **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`). Click **Continue → Done**. Leave the optional user access fields empty unless your administrator requires them. [Google Cloud service accounts](https://docs.cloud.google.com/iam/docs/service-accounts-create) · [FCM roles](https://docs.cloud.google.com/iam/docs/roles-permissions/firebasecloudmessaging)
4. The current worker reads a private JSON credential. If agency policy permits creating one, open the dedicated account and choose **Keys → Add key → Create new key → JSON → Create**. Move it directly into the approved secret-handling process. If key creation is blocked, keep that policy in place and have the administrator arrange keyless authentication with a corresponding worker change. [Google key management guidance](https://docs.cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys) · [Key creation steps](https://docs.cloud.google.com/iam/docs/keys-create-delete)
5. In the worker host's secret settings, supply these runtime variables. Keep all three out of the Android configuration and every `VITE_` variable.

   | Worker variable | Value |
   | --- | --- |
   | `FIREBASE_SERVICE_ACCOUNT_JSON` | Complete private service-account JSON as a single secret value, including the braces |
   | `SUPABASE_URL` | Staging Supabase project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Staging Supabase server key |

6. Confirm the [Android migration](supabase/migrations/20261213133201_taskflow_android.sql) is installed on the isolated staging database and the matching TaskFlow website is available. Use fictional staff accounts.
7. From the server's `taskflow-app` directory, start `npm run android:worker` with those variables available to the process. Keep it running. The worker checks the queue every ten seconds and can be quiet when the queue is empty. If you already run the scheduled API worker, keep just that runner.

## 7. Build and install a fresh staging APK

The previous debug APK was built without Firebase. Adding the file on your Mac cannot change an APK that is already installed.

1. Follow [Android staging setup](taskflow-app/ANDROID.md#staging-setup) for Node 24, JDK 21, the Android SDK and the staging environment. Verify `.env.android-staging.local` explicitly sets `VITE_TASKFLOW_ORIGIN`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for staging.
2. Once the tools and dependencies are ready, run the build in Terminal.

   ```bash
   cd ~/Projects/philfida-taskmanage/taskflow-app
   npm run android:debug
   ```

3. Look for **BUILD SUCCESSFUL**. If the log says **No google-services.json**, repeat steps 3–4 and rebuild. The debug build can succeed with alerts disabled.
4. On an approved Android phone with Google Play services, install the newly built `android/app/build/outputs/apk/debug/app-debug.apk` using your organization's approved installation method.

## 8. Check delivery on a locked phone

1. Sign in to the new APK with an active staging staff account. Open **My profile → Settings → Android alerts**.
2. Switch on **Tasks** and **Chat**. Choose **Allow** if Android asks for notification permission. Wait for **Android alerts are on.**
3. Tap **Send a test alert** and immediately lock the phone. Expect a TaskFlow alert reading **TaskFlow alerts are working.** Android may hide the text until you unlock.
4. In the staging website, use a test director account to assign a task to the phone's staff account. Tap the new alert. Confirm the correct assignment opens, accept it and verify the director sees the update.
5. Send a chat message on that task. The chat alert should open the matching conversation. Confirm the lock screen shows no staff names, task titles or message text.

A worker log showing `accepted: 1` means Firebase accepted the send request. Record success only after the alert appears on the phone. [Android FCM requirements and permissions](https://firebase.google.com/docs/cloud-messaging/android/get-started)

## If something goes wrong

| What you see | What to check |
| --- | --- |
| **Registration failed** in TaskFlow Test | Check Google Play services and connectivity. Check the project ID, then try again. |
| **Phone registered** but no test arrived | Check Android notification settings, confirm the target project, copy the current token again and retry with the app in the background. |
| **No matching client found for package name** | Register the exact staging package in step 2, download its configuration and rebuild. |
| **Push is unavailable in this build** | Check the file location, rebuild and install the new APK. |
| You can see the inbox but no alerts | Check Android's notification settings for TaskFlow and both channels. Sign in again if the 30-minute idle lock elapsed. |
| The test was queued but no alert appeared | Keep the worker running, match its project ID to step 4, confirm the v1 API and sender role, then wait at least 30 seconds before retrying. |
| The test arrived but the tap opened the inbox | Use an actual task or chat alert to test routing. A test alert has no assignment. Inaccessible items also open the inbox. |
