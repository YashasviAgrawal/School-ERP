# VPS School ERP — Progress & Change Tracker

This file tracks **what has been built, what changed, and what is still pending**. The full scope and checklists live in [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress / partial · ⬜ pending · ⏭️ deferred (later phase)

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Project Foundation, Multi-tenant Core & Design System | ✅ | i18n dictionaries moved to cross-cutting work |
| 2 | Identity, Login & App Scope | ✅ | Student login deferred (setting defaults off); mobile-change UI lands with Module 6 |
| 3 | Roles & Permissions (RBAC) ★ | ✅ | Accountant role arrives with Fees (Module 11) |
| 4 | Platform Console & New-School Onboarding | ✅ | Data export is a recorded request for now; automatic export later |
| 5 | Academic Spine & Sessions | ✅ | Family app shows past years through Results (Module 9); moving a student between sections is on the student profile (Module 6) |
| 6 | People: Students, Staff & Guardians | ⬜ | |
| 7 | Academic Calendar & Attendance | ⬜ | |
| 8 | Timetable & Diary | ⬜ | |
| 9 | Tests, Exams, Marks & Report Cards | ⬜ | |
| 10 | Announcements, Parent Requests & Notification Centre | ⬜ | |
| 11 | Fees | ⏭️ | Later phase (struck out in the sketch) |

## Change log

_Newest first. Each entry: date · module · what changed._

### 2026-12-08 · Module 5 — Academic spine & sessions
- **Services** (`src/server/core/academics/`):
  - `sessions`: create (the first one becomes current), edit, delete upcoming, **Make current**.
    - Make current closes last year, applies the year-end decisions, activates draft assignments and raises `SessionMadeCurrent`.
    - Overlapping dates and duplicate names are refused.
  - `structure`: classes (standard Nursery → Class 12 list, custom, rename, reorder, remove if never used), sections per session (letters, room, capacity), subjects per class per session (presets by wing, copy to other classes).
  - `assignments`: one class teacher per section and one teacher per subject per section; the board shows gaps and each teacher's load; drafts can be confirmed together.
  - `enrollment`:
    - One active enrollment per student per session; a mid-year move closes the old one ("transferred") the day before.
    - A student leaving mid-year (TC) keeps their history.
    - Raises `StudentEnrolled` / `StudentLeft`.
    - Roll numbers: alphabetical or last year's order.
  - `rollover`: create next year, copy the structure (sections, subjects, assignments as drafts), per-section promotions and a progress summary.
    - `registerRolloverCopier` lets Timetable copy bell schedules later.
  - Every write checks the session: a closed session is read-only unless the person has `session.edit_closed`, and such corrections are marked in the audit log.
- **New column** `enrollments.outcome` (migration `0002_rollover_outcome`): the decision is stored during rollover but the current year's enrollment stays active until Make current, so attendance keeps working through March.
- **Screens** (`/admin/academics/*`, with a shared tab strip):
  - **Sessions**: a timeline with year progress, "starts in N days", per-session counts, and Make current with a plain-language confirmation.
  - **Classes & sections**:
    - Classes grouped by wing, with section cards (room, students against capacity, class teacher).
    - One-tap "+ Section" letters, plus a picker to add the standard classes.
  - **Subjects**: a class rail, colour badges, a teacher per section for each subject, preset chips, "Copy to classes".
  - **Teachers**: an assignment grid per class (sections × class teacher + subjects).
    - Uses a searchable picker that shows each teacher's load.
    - Has a "By teacher" view, and drafts are shown with dashed borders.
  - **Year-end rollover**: a 5-step guide (next session → copy → promotions → roll numbers → make current) with a promotion tile per section.
  - **Promotion sheet**:
    - Promote / Detain / Leaving for each student, with a target section and "Promote everyone else".
    - The final class completes school and becomes alumni.
    - A save bar with "Save & next section" and a warning about unsaved changes.
- **Common**: `ConfirmDialog` (shows a server error inside the dialog); the session picker labels closed sessions "Closed".
- **Past years stay readable**: section counts and rosters of a closed session show who finished the year there.
- **Tests:** `tests/academics.test.ts` (11 tests) runs a full year:
  - Sessions, classes, sections, subjects, assignments, enrollment moves and a mid-year leaver.
  - Isolation from another school.
  - A complete rollover into 2027-28: promote, detain, leave, graduate, roll numbers, Make current.
  - The closed year is locked, but can be corrected (with an audit entry) by someone holding `session.edit_closed`.
- Verified in the browser: Green Valley rolled over end-to-end from 2026-27 to 2027-28 (14 Class 8 students graduated, 87 placed); viewed the closed 2026-27 year; changed a subject teacher at St. Anthony's from the picker.

### 2026-12-08 · Module 4 — Platform console & new-school onboarding
- **Platform console** (`/platform`):
  - Overview: schools (live / onboarding), active students, staff · parents, people signed in this week.
  - Onboarding list with setup progress, module usage bars, recent activity.
- **Schools** (`/platform/schools`): search, status filter, student/staff counts and setup progress per row.
- **School detail**:
  - Setup checklist, module switches, plan picker, principal card with "Reset password", apps (admin sub-domain, branded parent app, common apps), recent activity.
  - Header actions: Support access, Edit profile, Suspend/Reactivate (reason required; staff are signed out at once), **Export** (a recorded request for now).
- **Onboard-a-school wizard** (`/platform/schools/new`), 5 steps:
  - School (code suggested from the name) → Brand & apps (colour picker, live phone preview) → Plan & modules → Principal → Review.
  - The success screen shows the temporary password once, with copy buttons.
  - If the principal's mobile already has a VPS login, that login is kept, no new password is issued and the screen says so.
  - Creates the school, modules, branded family app client and default roles, runs module seeders and sends the principal an SMS.
- **Plans & modules** (`/platform/plans`): edit each plan's module bundle.
- **App clients** (`/platform/clients`): minimum and latest versions per client; these drive `updateRequired` in `/config`.
- **Audited support access** (`/platform/support`):
  - A reason (10+ characters) and an optional ticket reference are required; access is limited to 30 min, 1 h or 4 h.
  - The read-only viewer shows a banner with the expiry and an "End access" button.
  - Opening, every view and closing are written to the school's own audit log.
  - Backed by a new table `support_grants` (migration `0001_support_access`).
- **Platform audit log** (`/platform/audit`): cross-school, school filter chips, search, expandable before/after, "Load older".
- **School side**:
  - Admin dashboard shows the **setup checklist** while the school is onboarding:
    - 8 required steps and 1 optional step, each with a Start/Open button.
    - **Go live** stays locked until every required step is done.
    - Going live welcomes every teacher and parent in the app and by SMS.
  - **Settings** (`/admin/settings`):
    - Logo upload (PNG/JPG/WebP, max 2 MB) served from a public `/api/schools/{code}/logo` route.
    - School profile and brand colour.
    - Grouped preferences (attendance, marks, diary, privacy, year-end), with module-aware hiding.
    - Read-only module list.
  - **Audit log** (`/admin/audit`): says plainly when VPS support looked at the school's data, and why.
- **Setup-step registry** (`registerSetupStep`): later modules add their own steps without touching the checklist.
- **Fixes:**
  - `Field` now links its label to the input (`id`, `aria-invalid`, `aria-describedby`), which improves accessibility and makes tests reliable.
  - All timestamps (audit rows, dates) are shown in India time whatever the server's time zone.
- **Tests:** `tests/platform.test.ts` (8 tests):
  - Onboarding: plan-filtered modules, principal signs in with the temporary password and holds every permission, unique code, existing account kept.
  - Go-live is blocked until setup is complete, then works once.
  - Support grants are validated, visible only to their owner, can be ended and are audited for the school.
  - Suspending a school revokes its refresh tokens.
- Verified in the browser: onboarded "Sunrise International School", signed in as its new principal and saw the checklist; opened and viewed support access for Green Valley and saw it in Green Valley's own audit log; requested an export.

### 2026-12-08 · Module 3 — Roles & Permissions ★ (added feature)
- **Roles page** (`/admin/roles`):
  - Role cards with colour, built-in/custom badge, a permission meter and member avatars.
  - Explainer strip ("Roles say what · Assignments say where · Always safe").
  - "Add a custom role" tile.
  - Fixed Parent/Student roles shown for clarity.
- **Create / rename / duplicate / delete:**
  - New roles can start blank or as a copy of any role.
  - Names are unique per school, ignoring case.
  - Built-in roles can't be deleted.
- **Permission matrix** (`/admin/roles/[id]`):
  - Grouped by module, with a "select all in module" switch and search.
  - Per-permission scope: **Whole school** or **Assigned only**, with the assignment rule spelled out.
  - "Module off" badges when the school's plan doesn't include a module.
  - Changed rows are highlighted; a floating save bar offers discard/save and warns before leaving with unsaved changes.
- **Staff access** (`/admin/roles/people`): search, filter chips by role (including "No role"), multi-role assignment dialog.
- **Effective access** (`/admin/roles/people/[userId]`):
  - Every permission with its scope and the role(s) it comes from.
  - The person's teaching assignments in words ("Class teacher: 7-B · Mathematics: 6-A, 6-B…").
  - Which apps they can use.
- **Guards:**
  - The Principal role always has every permission, including permissions added by future modules (enforced in the engine). Its matrix is read-only.
  - At least one active staff member must keep "Manage roles & permissions".
  - You can't remove your own access; another principal must do it.
  - "Assigned only" is refused for permissions that are always school-wide.
- **Audit:** `role.created`, `role.updated`, `role.permissions_changed` (with a +added/−removed summary and before/after), `role.deleted`, `staff.roles_changed`.
- **Client helpers:** `PermissionsProvider`, `useCan()`, `<Can>` for client components (the server re-checks every action). Reusable `UrlSearch` box.
- **Teacher app:** "Open the admin panel" link for teachers whose roles include school-wide work (e.g. an Exam coordinator).
- **Tests:** 34 new.
  - The doc's matrix checked across principal, school admin, class teacher, subject teacher and office staff.
  - Assignment rules and module-off denial.
  - A custom "Exam coordinator" role working immediately.
  - Name clash, locked principal, system-role delete, invalid scope, last role manager, self-lockout, and cross-school access.
- **Demo seed:** Neha (EMP010) is now exactly class teacher of 7-B and Maths teacher of 6-A to 8-B.

### 2026-12-08 · Module 2 — Identity, login & app scope
- **Accounts:** one `users` row per mobile number; `devices`, `refresh_tokens`, `otp_codes`, `platform_staff`. The `staff` table is the school membership (one account can belong to two schools).
- **OTP:** 6 digits, keyed-HMAC hash, 5-minute expiry, 5 attempts, rate limits per number and per IP. Console SMS provider in dev; the code is shown on screen when `OTP_PROVIDER=console`.
- **Passwords:** bcrypt; admin login = school code + email/mobile/employee ID + password, then an OTP second step. Teacher can use employee ID + password. Platform login = email + password + OTP.
- **Tokens:** 15-minute access JWT, audience = surface. Rotating refresh token per device, stored hashed, with reuse detection that revokes the whole token family. Admin/platform sessions slide for 30 minutes (12-hour cap); teacher/family last 90 days (1-year cap).
- **Scope builder:** a token holds only what the calling app allows. A branded family app (`family-{CODE}`) sees only that school's children; the common app sees every school.
- **`proxy.ts`:** refreshes web cookies transparently; surface contexts (`getAdminContext`, `getTeacherContext`, `getFamilyContext`, `getPlatformContext`).
- **Login screens:** admin, teacher (OTP or employee ID tabs), parent (common and branded via `?school=CODE`), platform. Includes the "not registered — contact the school office" message, OTP boxes with paste/auto-advance, resend timer, and demo accounts panel (dev only).
- **Shells:**
  - Admin/platform: sidebar, ⌘K palette, session picker with a read-only past-year banner, user menu, and 30-minute idle logout with a warning.
  - Teacher/family: mobile shell with bottom tabs. Teachers get a school switcher; families get a child bar (photo, name, class, grouped by school) that remembers the last child and re-themes to that child's school colour.
- **Home screens:** teacher home (greeting, pending, my classes, quick actions) and family home (child hero, Today cards).
- **Notifications:** inbox for admin, teacher and family (grouped Today/Yesterday/This week, unread dots, mark all read). Opening an alert marks it read, switches to the right child and deep-links.
- **Profile pages:** admin and platform.
- **Sessions:** "Sign out everywhere" plus a normal sign-out.
- **REST v1 for native apps:**
  - `POST /api/auth/v1/otp/send`, `/otp/verify`, `/password/login`, `/token/refresh`, `/logout`
  - `GET /api/{surface}/v1/config` (modules, permissions, min/latest app version, update flags)
  - `GET /api/family/v1/me/children`
  - One error shape; `X-Client-Id`, `X-App-Version`, `X-API-Version` and Deprecation/Sunset headers.
- **Audit:** every login is audited.
- **Demo seed:** 2 schools (St. Anthony's premium, Green Valley standard), 437 students, 25 staff, sibling families across schools, and welcome notifications.

### 2026-12-08 · Module 1 — Foundation
- Next.js 16.5 (App Router, React 19.3, Turbopack), TypeScript strict, Tailwind 4, ESLint, Vitest.
- PostgreSQL 16 + Drizzle ORM. Two roles: `vps_owner` (owns tables, runs migrations) and `vps_app` (runtime role: no superuser, no BYPASSRLS).
- `scripts/rls.sql` turns on and forces RLS with a `tenant_isolation` policy on **every** table that has `school_id`, plus self-read policies for guardian links, staff and notifications.
- Composite tenant foreign keys (`school_id, id`) so a row can never point at another school's row.
- `withTenant` / `withUser` / `withSystem` transaction helpers set `app.school_id`, `app.user_id`, `app.platform`.
- Event bus with a transactional outbox (`emit` inside the transaction; the dispatcher drains after commit; worker script retries with backoff).
- Audit log helper, signed file URLs (HMAC + expiry), typed school settings with defaults, idempotency keys and rate-limit tables, API error shape.
- Module & permission registry (13 modules, 33 permissions), default school roles, platform roles, plans.
- Design system: oklch tokens with a per-school `--brand` override, light/dark mode. Button, inputs, checkbox/switch, badge, card, dialog/sheet, dropdown, tabs, tooltip, popover, progress, avatar, table, skeleton, empty state, stat card, toasts, command palette.
- Landing page with the four surface cards.
- Tests: 7 tenant-isolation tests (cross-school reads return 0 rows; cross-school inserts/moves are rejected; every `school_id` table has forced RLS; the app role cannot bypass RLS).

### 2026-12-08 · Planning
- Read and analysed the 32-page *System Design & Flow Document*.
- Created `PLAN.md`: analysis, architecture, 10 modules with checklists, open-decision defaults, roadmap mapping.
- Created this tracker.

## Pending (next up)
- **Module 6** (next) — People: students (admit with sibling prompt, profile, move section, leave/TC), staff, guardians, Excel import.
- Modules 7–10 — attendance & calendar, timetable & diary, assessments, communication.
- Cross-cutting: Hindi dictionaries, first-launch tour, privacy notice, PWA icons.
- Later: automatic data export (Excel per module, signed link), logo/brand applied to branded native app builds.

## Decisions log
| Date | Decision | Why |
|---|---|---|
| 2026-12-08 | Next.js 16 App Router + TypeScript + PostgreSQL 16 + Drizzle ORM | Requested stack is Next.js; Drizzle keeps SQL explicit, which suits row-level security |
| 2026-12-08 | Teacher & family apps built as mobile-first PWAs inside the same Next.js app | One codebase now; REST `/api/{surface}/v1` kept for future native apps |
| 2026-12-08 | Fees deferred to Module 11 | Struck out in the sketch (doc open decision) |
| 2026-12-08 | Per-permission scope `school` / `assigned` | Implements "class teacher vs subject teacher are the same role" from the doc |
| 2026-12-08 | `cacheComponents` left off | Every screen is per-user and per-school; request-time rendering keeps the tenant context simple |
| 2026-12-08 | The `staff` table doubles as `school_memberships` | A teacher in two schools has one user and two staff rows; no duplicate table |
| 2026-12-08 | RLS policies applied by `scripts/rls.sql` after every migration (no separate `db:rls`) | New tables with `school_id` can never be missed |
| 2026-12-08 | Student login deferred | Doc open decision; setting `auth.studentLogin` exists and defaults off |
| 2026-12-08 | Custom JWT (jose) + rotating refresh tokens instead of an auth library | Per-app scope, device-bound refresh and reuse detection are core requirements |
| 2026-12-08 | Principal = every permission, enforced in the engine (not only stored rows) | New modules' permissions reach the principal automatically; a school can never lock itself out |
| 2026-12-08 | Assignment rules `class_teacher` / `section` / `subject` per permission | Encodes the doc's "class teacher vs subject teacher" rules without extra roles |
| 2026-12-08 | Permission changes apply on the next page load (no token re-issue) | Permissions are loaded per request from the database; tokens carry identity and app scope only |
| 2026-12-08 | Support access = a time-boxed `support_grants` row; the viewer runs under the school's own tenant context | VPS staff never get a general bypass; each visit is limited, read-only and visible to the school |
| 2026-12-08 | If a principal's mobile already has a login, onboarding keeps it (no new temp password) | One person, one login across schools; avoids overwriting a password someone already uses |
| 2026-12-08 | Setup checklist is a registry of steps | Each module adds its own go-live requirement without editing the checklist |
| 2026-12-08 | School logos are served from a public route (only keys under that school's folder) | Login screens and parent apps show the logo before anyone signs in |
| 2026-12-08 | Year-end decisions stored on the enrollment (`outcome`) and applied at Make current | The current year keeps running normally while next year is prepared |
| 2026-12-08 | Copied teacher assignments start as drafts; drafts become active at Make current | The office reviews last year's assignments instead of retyping them |
| 2026-12-08 | A principal can correct closed sessions (they hold every permission); others need `session.edit_closed` | Matches the doc's "read-only unless allowed"; every correction is audited |
