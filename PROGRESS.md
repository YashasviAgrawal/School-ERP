# VPS School ERP — Progress & Change Tracker

This file tracks **what has been built, what changed, and what is still pending**. The full scope and checklists live in [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress / partial · ⬜ pending · ⏭️ deferred (later phase)

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Project Foundation, Multi-tenant Core & Design System | ✅ | i18n dictionaries moved to cross-cutting work |
| 2 | Identity, Login & App Scope | ✅ | Student login deferred (setting defaults off); mobile-change UI lands with Module 6 |
| 3 | Roles & Permissions (RBAC) ★ | ✅ | Accountant role arrives with Fees (Module 11) |
| 4 | Platform Console & New-School Onboarding | ⬜ | |
| 5 | Academic Spine & Sessions | ⬜ | |
| 6 | People: Students, Staff & Guardians | ⬜ | |
| 7 | Academic Calendar & Attendance | ⬜ | |
| 8 | Timetable & Diary | ⬜ | |
| 9 | Tests, Exams, Marks & Report Cards | ⬜ | |
| 10 | Announcements, Parent Requests & Notification Centre | ⬜ | |
| 11 | Fees | ⏭️ | Later phase (struck out in the sketch) |

## Change log

_Newest first. Each entry: date · module · what changed._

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
- **Module 4** (next) — Platform console & onboarding wizard, school setup checklist.
- Module 5 — Academic spine CRUD & rollover.
- Module 6 — People (students, staff, guardians, Excel import).
- Modules 7–10 — attendance & calendar, timetable & diary, assessments, communication.
- Cross-cutting: Hindi dictionaries, first-launch tour, privacy notice, PWA icons.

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
