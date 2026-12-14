# TaskFlow — PhilFIDA Task Management System

[Caraga TMS](https://caraga-tms.vercel.app/) is the main application. Android
packages the same React interface. Each environment has one Supabase backend
for both clients. Use `npm run pilot:local` for development with the existing
staging project. Anyone can download [Android 1.9.4](https://caraga-tms.vercel.app/android)
by button or QR code. Staff sign in or request an account in the app.

See the [release notes](../CHANGELOG.md) and [Android build and notification guide](ANDROID.md).
The [staging handoff](../STAGING.md) records the earlier pilot.

### Account and updates

Use **My profile → Settings → Personal details** to edit your profile. The bell contains Android updates. On 1.9.2, follow the instructions in the bell and choose **My profile → Settings → Update TaskFlow**. See the [upgrade guide](ANDROID.md#getting-updates).

### Regional administration and photos

See [regional access](../supabase/operations/REGIONAL-ACCESS.md) for activation and recovery. Administrators can edit staff across their own region, manage approvals, post updates and review diagnostics. Directors, Records and Unit Heads retain dispatch. All five roles can save a profile photo up to 10 MB from **My profile**.

### Suggestions

Staff use **Suggestions** or **Suggest** to send a bug or idea directly to the regional Administrator with up to five screenshots, 5 MB each. Administrators review these in **Suggestion inbox**. See the [Android guide](ANDROID.md) for the web and mobile controls.

### Android widget

Choose **My profile → Settings → App → Home screen widget → Show my tasks**, then
**Add to home screen**. The widget displays your open count and rotates
through up to five tasks. Anyone viewing your home screen can read the titles
and deadlines. Tap the arrow to refresh, or tap the bar to open TaskFlow.

### Workspace tour

The first time you enter each workspace, select **Next** to follow the
highlighted controls or **Skip tour** to get straight to work. To replay it,
select your initials, then **Settings → Workspace tour → Start tour**. The **Show at every
sign-in** switch controls future logins for that account and role on this
device. Turn it off to keep the tour manual. Web and Android save this
choice separately.

A comprehensive task management application for the Philippine Fiber Industry Development Authority (PhilFIDA). TaskFlow enables efficient task dispatch, tracking, and collaboration with role-based access control and real-time synchronization.

## 🎯 Overview

TaskFlow is a modern, full-featured task management system designed to streamline workflow operations across organizational hierarchies. It supports four user roles (Director, Records, Unit Head and Employee) with role-specific dashboards, real-time task updates, collaborative messaging, and file attachment capabilities.

### Key Features
- **Multi-role Access Control**: Director, Records, Unit Head, and Employee dashboards
- **Comprehensive Responsive Design**: Fluid scaling from mobile (320px) to ultra-wide (1920px+)
- **Task sync** refreshes the workspace every 15 seconds during use.
- **In-task Collaboration**: Chat with file attachments and message read-state tracking
- **Task Lifecycle Management**: Assigned → Received → Completed workflow with archive support
- **File Management**: Upload, preview, and download attachments (Supabase Storage)
- **Notifications System**: Real-time notifications with sound alerts and read tracking
- **Personal Calendar**: Task deadlines + custom todo management
- **Presence Status**: Available / Official Travel / On Leave status tracking
- **User Management**: Director-controlled user approval, roles, and deactivation
- **Initials-based Profiles**: Clean, fast-loading user avatars using initials only
- **Task Analytics**: Timeline view, task history, and bulk operations
- **Google OAuth**: Integrated Google authentication with account approval workflow
- **Touch-friendly Interface**: Optimized for mobile devices with proper touch targets
- **Modern UI Components**: Consistent design system with PhilFIDA branding

### Account access

The staging builds verify the active staff session on the server. Both sign-in
methods require Director approval for a new account. See the
[production gate](ANDROID.md#production-gate) before using real personnel data.

## 🏗️ Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18, Vite, React Router DOM |
| **Styling** | Tailwind CSS, PostCSS |
| **State Management** | Zustand with an in-memory staff profile |
| **Backend/Database** | Supabase (PostgreSQL, Auth, Realtime, Storage) |
| **Web deployment** | Existing Caraga TMS project on Vercel |
| **Android** | Capacitor and Firebase Cloud Messaging |
| **Package Manager** | npm |

---

## 📁 Project Structure

```text
taskflow-app/
├── src/             Shared React application
│   ├── pages/       Login and four role dashboards
│   ├── components/  Workspace, tasks, chat, calendar and account management
│   ├── hooks/       Session lifecycle and synchronization
│   ├── lib/         Data access, enrollment, routing and device integration
│   ├── store/       Zustand workspace state
│   └── styles/      Responsive interface
├── android/         Capacitor shell and native integrations
├── public/          Web assets and service worker
├── api/             Vercel endpoints
├── server/          Trusted release and notification helpers
├── scripts/         Build and release tools
├── tests/           Node regression tests
└── qa/              Staging browser and APK checks
```

Shared migrations, pilot patches and the hosted notification sender are in
[the repository Supabase folder](../supabase/README.md).

## 🚀 Quick Start

### Prerequisites
- **Node.js 24.x** (https://nodejs.org)
- **npm** or **yarn**
- **Supabase project** with configured tables and auth (see [database notes](../supabase/README.md))

> **Note:** Node.js 24.x is required (see `package.json`).

> Keep `.env.taskflow-pilot.local` separate from the normal web build settings.

### Local Development

```bash
# 1. Navigate to project directory
cd taskflow-app

# 2. Install dependencies
npm install

# 3. On the configured staging Mac, use the isolated pilot settings.
npm run pilot:local

# 4. Open http://127.0.0.1:4176/ and use the staging test accounts.
# For a separate local Supabase stack, see ../LOCAL_DEV_SETUP.md.
```

### Available Scripts

```bash
npm run pilot:local # Isolated staging website on http://127.0.0.1:4176/
npm run dev      # Start Vite with an isolated local database
npm run build    # Build for production (outputs to dist/)
npm run preview  # Preview production build locally
```

### Additional Scripts

```bash
npm test         # Run the Node regression suite
```

---

## 📦 Deployment

Production uses the existing Vercel project with `taskflow-app` as its root.
Merging to `main` deploys it. Follow the [release checklist](../STAGING.md#next-release-steps)
first. The [build configuration](vercel.json) preserves API routes and Android
App Links. The web release and the signed Android package must use the same
production project and staff records.

## 🔐 Authentication & Authorization

### Login Methods

#### Manual Login
- **Username**: Personnel ID
- The server checks the password and returns a revocable staff session.
- Validates `AccountStatus` (Active/Pending/Deactivated)

#### Google OAuth
- **Provider**: Google Auth via Supabase
- **Flow**: PKCE (Proof Key for Code Exchange) for security
- **New Users**: Auto-created with `Role: 'Employee'` and `AccountStatus: 'Pending'`
- **First-time**: Requires Director approval before full access

### User Roles & Permissions

| Role | Capabilities |
|------|-------------|
| **Director** | Full system control, user management, task dispatch to all units, archive management, view all analytics |
| **Records** | Regional dispatch, monitoring, editing, announcements and archives |
| **Unit Head** | Unit monitoring, assign tasks to unit employees, view unit-specific data, accept/complete tasks, manage unit calendar |
| **Employee** | Personal task dashboard, accept/complete tasks, view deadlines, in-task chat, personal calendar |

### Session Management
- The current build keeps profiles in memory. It restores the staff session from browser storage or the native device plugin and verifies it with the server.
- The app checks a 30-minute inactivity limit. Sign-out clears the workspace and queues session revocation if offline.

---

## 💾 Database & Storage

### Supabase Integration

#### Key Tables
- **Users** — Personnel information, roles, account status
**Tasks** — Task definitions, status, deadlines, assignments, region
- **Comments** — Task messages, file attachments (JSON-stored)
- **Notifications** — User notifications with type and read status
- **TaskHistory** — Audit log of task actions and changes

#### Storage Bucket
- **Bucket Name**: `taskflow-files`
- **Usage**: Task attachments, chat file uploads
- **File URLs**: Joined by `|` separator in database

#### Database Schema
See [complete-database-schema-fixed.sql](../complete-database-schema-fixed.sql) in the repo root for the complete schema, including:
- Column definitions for all tables
- Relationships and indexes
- Unit, Region, and AccountStatus enum backfills

### Real-time Synchronization
- **Subscriptions**: Tasks, Comments, Notifications, Users
- **Polling**: Every 15 seconds in staging. Realtime clients refresh the full workspace every two minutes.
- **Message Format**: JSON for attachments and complex data structures

### Region Support
- **Region column**: Both Users and Tasks now support a `Region` column for filtering and assignment.

---

## 🎨 Styling & Branding

- **CSS Framework**: Tailwind CSS 3.4.10 with custom configuration
- **Fonts**: DM Sans (Google Fonts)
- **Icons**: Bootstrap Icons
- **Brand Colors**: PhilFIDA green/gold government scheme
- **Responsive System**: Comprehensive fluid scaling (320px - 1920px+)
- **Breakpoints**: xs(475px), sm(640px), md(768px), lg(1024px), xl(1280px), 2xl(1536px), 3xl(1920px)
- **Mobile-First**: Touch-friendly targets (44px minimum), safe area support
- **Component System**: Responsive utilities for buttons, inputs, modals, tables

### Responsive Features
- **Fluid Typography**: Scales from 14px to 20px across screen sizes
- **Adaptive Layouts**: Sidebar, main content, and modals scale intelligently
- **Touch Optimization**: Larger tap targets on mobile devices
- **Ultra-wide Support**: Optimized for 4K and ultra-wide displays
- **Container Utilities**: Smart padding and max-width management
- **Print Styles**: Clean documentation printing support

---

## 🔑 Important Implementation Notes

### Session & State
- **Session Object**: Contains user data (ID, Name, Email, Role, Unit, etc.)
- **Global Data**: Fetched from Supabase after login, stored in Zustand
- **Persistence**: The client restores the session grant and fetches a fresh profile and workspace.

### File Handling
- **Upload**: Via `uploadFiles()` in [src/lib/api.js](./src/lib/api.js)
- **Storage**: Private pilot bucket with temporary signed previews
- **Chat Attachments**: Embedded as JSON `{ text, files }` in Message column
- **Preview**: `Lightbox.jsx` component handles rendering and downloads

### Audio & Notifications
- **Sound**: Plays on first user interaction (unlocked via click in `main.jsx`)
- **Notifications**: Real-time updates with read-state tracking
- **Notification Types**: Task assignment, comments, status changes

### Environment Configuration
- The Supabase client reads its project URL and publishable key from build configuration.
- **PKCE Auth**: Configured with `detectSessionInUrl: false` for security
- **Callback Handling**: Manual parsing of OAuth callback data (code exchange)

> **Tip:** Keep service credentials out of client builds, Vite variables and Git.

---

## 📚 Core Features Explained

### Task Workflow
1. **Dispatch** (Director/Unit Head) — Create task with priority, deadline, attachments
2. **Receive** (Employee) — Accept task to start progress
3. **Complete** (Employee) — Mark task finished with notes
4. **Archive** — Director can hide completed tasks; restore/delete available

### Real-time Chat
- In-task messaging with read-state indicators
- File attachment support (images, PDFs, documents)
- Stored as plain text or JSON with file references

### Presence Management
- **Status Options**: Available, Official Travel, On Leave
- **Visual Indicators**: User status popover in headers
- **Sync**: Updates reflect across all pages in real-time

### Personal Calendar
- **Storage**: Private server-side reminders in staging. Legacy web reminders remain local pending migration.
- **Features**: Task deadline sync, custom todos, drag-to-reschedule
- **Isolation**: Per-user events and todos

---

## 🐛 Troubleshooting

| Issue | Solution |
|-------|----------|
| Blank screen on load | Wait for Zustand hydration; check console for auth errors |
| Files not uploading | Check the staff session, storage policies and attachment path. Keep the bucket private. |
| Notifications not appearing | Check Supabase Realtime subscriptions; verify email in Users table |
| Google login fails | Confirm Google OAuth app is configured in Supabase; check redirect URLs |
| Sync delays | Normal (15-30s poll); check network tab for Supabase latency |

| Region errors | Ensure Region column is set for all users and tasks |

---

## Security and release review

The pilot hashes newly registered and changed passwords. Older staff credentials
and data access policies need review before the shared release. See
[the database notes](../supabase/README.md) and [release checks](ANDROID.md#production-gate).

## Recent Improvements (April 2026)

### Bug Fixes (April 16, 2026)
- **ProfilePic Consistency**: Removed external ui-avatars.com service dependency. All profile pictures now use initials-based avatars as documented, improving performance and privacy.
- **Form Submission Fix**: Removed duplicate onKeyDown handler in LoginPage that could cause double form submission on Enter key press.
- **Code Cleanup**: Standardized ProfilePic handling across registerUser, updateProfile, EditProfileModal, and DirectorProfileModal.

### Responsive System Overhaul
- **Complete UI Responsiveness**: Fluid scaling from 320px to 1920px+
- **Touch-Friendly Design**: 44px minimum touch targets for mobile
- **Adaptive Components**: Responsive buttons, inputs, modals, and tables
- **Fluid Typography**: Dynamic font sizing across all breakpoints
- **Ultra-Wide Support**: Optimized for 4K and ultra-wide displays
- **Safe Area Support**: Compatible with notched phones and tablets

### User Profile System
- **Initials-Based Avatars**: Replaced external avatar services with clean initials
- **Consistent Design**: All user profiles use same styling approach
- **Fast Loading**: No external dependencies for profile pictures
- **Accessibility**: Better contrast and readability

### Login Form Improvements
- **Fixed Input Overlap**: Proper padding for icon placeholders
- **Responsive Layout**: Adapts beautifully across all screen sizes
- **Touch Optimization**: Larger tap targets on mobile devices

### Component Enhancements
- **Modern CSS Architecture**: Comprehensive responsive utility classes
- **Better Mobile Experience**: Improved navigation and interactions
- **Performance Optimizations**: Reduced external dependencies
- **Consistent Branding**: Unified PhilFIDA green/gold theme

---

## Development checklist and references

Use [the staging handoff](../STAGING.md) for current tests, outstanding checks
and rollback guidance. The [user guide](../PHILFIDA_TASKFLOW_MANUAL.md) and
[system overview](../SYSTEM_DOCUMENTATION.md) describe an older web version.

- [Supabase documentation](https://supabase.com/docs)
- [React documentation](https://react.dev)
- [Tailwind CSS documentation](https://tailwindcss.com/docs)

## 📄 License

Internal PhilFIDA Project. All rights reserved.

---

Updated 14 December 2026 for staging 1.4.
