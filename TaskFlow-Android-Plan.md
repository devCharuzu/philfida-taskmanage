# PhilFIDA TaskFlow for Android

This plan records the original pilot. See the [release notes](CHANGELOG.md)
for the subsequent 1.6 rollout and outstanding device checks.

**Proposed implementation plan · 13 December 2026**
Prepared against [GitHub revision 635da29](https://github.com/devCharuzu/philfida-taskmanage/commit/635da296c1b1c3587352af63a8648f074a408fe9). No application, database or deployment changes were made for this plan.

## Milestones as of 14 December 2026

[Caraga TMS](https://caraga-tms.vercel.app/) remains the main website. Both
clients share the React interface and one backend per environment. Keep the
merge on hold until acceptance and release review. See [current evidence](STAGING.md).

| Phase | Verified so far | Still required |
| --- | --- | --- |
| 1. Feasibility | Physical test alert and earlier emulator task journey | Locked phone task and chat taps on the current build, agency device policy |
| 2. Android and sign-in | Staging 1.5 builds, employee approval, four browser roles, shared Google client and successful Google login on a physical Android phone | Same-account web login and assignment, Google approval, warm and cold Android returns, device checks and production schema review |
| 3. Notifications | Hosted staging Android sender, private Web Push claims and simulated Chrome delivery | 40 observed task and chat alerts and real browser delivery |
| 4. Distribution | APK metadata and signer checks, protected download tests and database rollback rehearsal | Agency certificate, Firebase configuration, physical upgrade and approved private hosting |
| 5. Staff pilot | Director checklist and anonymous export available | 5–10 staff across all four roles and acceptance review |

## Decision

Build a signed Android APK from the current React and Vite project with [Capacitor](https://capacitorjs.com/docs/getting-started). Keep the current mobile layout and Supabase data. Use [Firebase Cloud Messaging](https://capacitorjs.com/docs/apis/push-notifications) for Android alerts. Deliver official releases from a private Supabase Storage bucket through a staff-only download page on TaskFlow.

The first pilot should prove one complete journey. A director dispatches a task on the website. A staff member's locked phone shows a discreet alert. Tapping it opens the right assignment, with sign-in first if required. Acceptance appears on the director's existing monitor. Repeat with a chat message and a second account on the same phone.

## What we can reuse

| Current component | Android work |
| --- | --- |
| [Workspace](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/src/components/Workspace.jsx), task browser and responsive styles | Build the same components and breakpoints into the APK. Preserve the seal, green and gold navigation, list and board, filters, calendar, roster and profile. |
| [Settings](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/src/components/SettingsModal.jsx) | The Android button already points to `/downloads/taskflow.apk`. A live header check returned HTTP 200 with HTML named `index.html`. No signed APK was in the repository. Show the download only when a release exists. |
| [Notifications API](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/src/lib/api.js), [Web Push sender](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/api/push-send.js) and [service worker](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/public/sw.js) | Reuse notification records, recipients and task references. Keep browser delivery. Add Android registrations and a trusted delivery worker. Current web push opens the home page and delivery is requested by the sender's browser. |
| [Session store](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/src/store/useStore.js) and [app startup](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/taskflow-app/src/App.jsx) | The manual sign-in path puts the password into the persisted session. Resolve this before real staff testing. The existing 30-minute idle rule also needs to work after the phone sleeps. |
| [Announcements](https://github.com/devCharuzu/philfida-taskmanage/blob/635da29/announcements.sql) | Announcements use separate recipient records. Add an explicit recipient event if announcement alerts are included. Task and chat alerts come first. |

## Release plan

Estimates assume one developer, access to an agency account, staging, and representative phones. They are planning estimates. Agency approvals and verification may add elapsed time.

| Phase | Working days | Deliverable and exit test |
| --- | --- | --- |
| 1. Prove feasibility | 1–2 | Check actual phones, installation policy and Google service availability. Build a staging APK with the current mobile UI and prove the locked-phone task journey using test accounts. Try browser alerts on the same phones as a baseline. |
| 2. Integrate the Android shell and sign-in | 3–5 | Package the Vite build from `dist` in a separate Android target. Verify both sign-in methods, logout, the idle lock and account changes. Test all four roles and existing attachments. |
| 3. Deliver notifications reliably | 3–5 | Add device registration, server dispatch, retries, deduplication, permission prompts, notification settings and navigation to the right item. Test web-to-phone and phone-to-web workflows. |
| 4. Prepare distribution and updates | 2–3 | Sign a release APK, publish it to private storage, wire up Settings and install an update over the first version without uninstalling. |
| 5. Staff pilot | 5 | Start with 5–10 personnel across all four roles. Observe installation, delivery and usability on actual phones. Fix issues, repeat failed tests and expand by unit only after acceptance. |

**Planning range** is 9–15 developer days to a pilot build, then about a week for pilot observation. Re-estimate after phase 1 if the existing sign-in design requires a larger migration.

## Engineering decisions

### Shared mobile interface

- Add Capacitor to `taskflow-app` and keep the Android project alongside the web build. Use a dedicated staging application ID and a stable agency-owned production ID. Bundle a reviewed build into each APK. A web deployment will not silently change installed copies.
- Use version-matched Capacitor plugins and the [documented Android toolchain](https://capacitorjs.com/docs/android). The current shell reports Node 22, while the project specifies Node 24. Switch to Node 24 and confirm the SDK, JDK, Android Studio and build tools during setup. See [environment prerequisites](https://capacitorjs.com/docs/getting-started/environment-setup).
- Adapt Android Back, edge-to-edge insets, keyboard resizing in chat, text scaling, file selection and opening attachments. Keep every role's existing actions. Use the native OS settings screen when notification permission has been denied.
- Use explicit, approved HTTPS origins for server calls. A relative address such as `/api/push-send` inside a bundled app would point to the app's local origin. Handle trusted external links in the browser. Show reconnection state and refresh on resume. Leave offline editing out of the first release.

### Identity and privacy

- Issue a server-verifiable session for approved personnel after either sign-in path. Replace reusable password storage and any password-dependent calls with validated session operations or fresh verification for sensitive actions. Keep session secrets in storage protected by [Android Keystore](https://developer.android.com/privacy-and-security/keystore). Never put server credentials or the APK signing key in client files.
- For Google sign-in use a system browser and a verified return link, with an allowlisted redirect and PKCE. Test dismissal, expired callbacks and a cold launch. See [Google OAuth policy](https://developers.google.com/identity/protocols/oauth2/policies), [Supabase mobile redirects](https://supabase.com/docs/guides/auth/native-mobile-deep-linking) and [Android App Links](https://developer.android.com/training/app-links/about).
- Bind device registration and download access to the active account verified by the server. Check role, region and current authorization when opening an item. Never use a caller-supplied employee ID as proof of identity.
- Preserve the 30-minute access lock. If agency policy permits, keep a separate, revocable alert enrollment while the app is locked. Require sign-in before showing any detail. On explicit logout, account switch, lost device or deactivation, revoke enrollment, remove pending routes and clear displayed alerts. Test offline logout and revalidate before sending.
- Keep the notification text generic, for example “You have a new task.” Include only an opaque event reference for routing. Keep names, file URLs, chat content and travel or leave details out of notification payloads and diagnostic logs. [FCM message privacy](https://firebase.google.com/docs/cloud-messaging/customize-messages/set-message-type) is relevant to this decision.

### Notification delivery

1. After sign-in explain the benefit, request [Android notification permission](https://developer.android.com/develop/ui/compose/notifications/notification-permission) when needed, and offer task and chat channels plus a test alert. Declining must leave the in-app inbox usable.
2. Register each installation separately. Track its current FCM registration, last refresh and revocation. Support more than one device per staff member and remove invalid registrations following [Firebase guidance](https://firebase.google.com/docs/cloud-messaging/manage-tokens).
3. Queue delivery when a notification record is committed. Dispatch through a trusted server worker using the [Firebase Admin SDK](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk). Check the actual recipient and active devices server-side. Use an event and installation identifier to avoid duplicate sends, retry transient failures and retain minimal delivery diagnostics. Keep the existing browser sender during migration and avoid dispatching the same web alert twice.
4. Use OS-visible notifications for background delivery. While the app is open, coordinate with the existing realtime bell so one event produces one alert. On a tap, resolve the reference to the authorized task or conversation. After sign-in, restore the intended destination. If the item is inaccessible or gone, show the inbox. See [Android message handling](https://firebase.google.com/docs/cloud-messaging/android/receive-messages).
5. A successful send request does not establish that the user saw the alert. Reconcile from the TaskFlow inbox on resume and reconnect. Record measured device delivery separately from server acceptance. Test battery restrictions, loss of connectivity and manual force-stop independently.

## Distribution without a Play Store listing

| Option | Recommendation |
| --- | --- |
| TaskFlow website plus [private Supabase Storage](https://supabase.com/docs/guides/storage/buckets/fundamentals) | Preferred for staff-owned phones. A signed-in user taps **Download Android app**. The backend checks active status and returns a short-lived download link. The APK itself can still be copied, so all application data requires sign-in. |
| [Firebase App Distribution](https://firebase.google.com/docs/app-distribution/android/distribute-console) | Optional for an invitation-only test group. Suitable for staging. Builds expire from the distribution dashboard after 150 days. |
| Agency-managed device catalog | Prefer the agency's approved distribution channel on managed phones if one exists. Confirm installation and update controls with IT before selecting the pilot group. |
| Existing mobile website | Keep available for unsupported devices and staff who cannot install APKs. Check existing Web Push delivery separately. |

**Installation experience.** A QR code should open the official TaskFlow download page. A signed-in person can start the download with one tap. Android can ask the user to allow installation from that browser and confirm installation. Agency device policy may block it. Do not instruct staff to bypass security controls. [Android website distribution](https://developer.android.com/distribute/marketing-tools/alternative-distribution) explains the process.

**Developer registration.** Use an organization-controlled Android Developer Console account and register the production package and signing certificate. This is separate from publishing on Google Play. Google describes a phased global expansion in 2027. Allow for the listed US$25 full-distribution registration fee and verify government-organization documentation early. See [Android verification](https://developer.android.com/developer-verification/guides), [rollout schedule](https://developer.android.com/blog/posts/android-developer-verification-2027) and [fee and identity FAQ](https://developer.android.com/developer-verification/guides/faq).

**Phone compatibility.** [Firebase's Android client requirements](https://firebase.google.com/docs/cloud-messaging/android/get-started) include Google components on the device. A Play Store listing is unnecessary. Check for phones without Google services and agency restrictions in the first phase. Keep the web inbox available and evaluate another push provider if unsupported devices are common.

**Updates.** Store immutable APK versions and publish current version, minimum compatible version, size, release notes and SHA-256 digest. Use the same application ID and [signing certificate](https://developer.android.com/studio/publish/app-signing) and increase the [version code](https://developer.android.com/studio/publish/versioning). Keep the release key under agency control with a protected recovery copy. Offer a user-confirmed update in the app. If a release is faulty, stop offering it, preserve web access and issue a corrected build with a higher version code.

## Pilot acceptance criteria

- At least one Director, Records staff member, Unit Head and Unit Personnel account complete their regular workflows. Try the smallest available phone, large system text, TalkBack, chat with the keyboard up and both Wi-Fi and mobile data.
- Run at least 40 controlled task and chat alerts across the pilot devices. Proposed target on connected, permission-enabled phones under normal power settings is at least 95% visible within 60 seconds. Log slow and missing alerts by device and OS state. Verify every event remains available in the inbox.
- Every tested tap opens the intended authorized record or a safe fallback. Zero wrong-account disclosures and duplicate Android alerts in the controlled tests. Verify locked, background, recently dismissed, offline, permission-denied, expired-session and signed-out states.
- Install and upgrade on representative staff devices, including a test of the agency's device policy. Confirm that web workflows and existing browser notifications still work.
- Defer general release on any unresolved account isolation issue, data exposure, broken sign-in, installation blocker or failed alert threshold. Publish the short installation guide and support contact with the approved release.
