# VPS School ERP — Build Plan (with checklist)

> Source: *VPS School ERP — System Design & Flow Document* (Dec 7, 2026, 32 pages).
> Stack: **Next.js 16 (App Router) · TypeScript · PostgreSQL 16 · Drizzle ORM · Tailwind CSS 4**.
> Live status of every item lives in [`PROGRESS.md`](./PROGRESS.md). This file is the *what* and *why*; PROGRESS is the *where are we*.

---

## 1. What the document asks for (analysis)

### 1.1 The product in one paragraph
VPS is a **multi-tenant School ERP**: one platform and one codebase serve many schools, and every school's data is kept apart by its own `school_id`. Five surfaces sit on **one versioned API** and **one shared PostgreSQL schema**. A person has **one account tied to one mobile number**; what they see depends on **which app they log in from**, not on the account.

### 1.2 The five surfaces

| Surface | Users | Scope | How we build it in Next.js |
|---|---|---|---|
| Platform console | VPS team (super admin) | All schools (audited) | `/platform` — desktop web |
| School admin panel | Principal, school admin, office staff | One school, limited by role | `/admin` — desktop web, sidebar layout |
| Teacher app | Teachers | One school at a time, own classes only | `/teacher` — mobile-first installable PWA |
| School-branded parent/student app | Parents & students of one school | Children in that school | `/family` opened through the school's client (`?school=CODE` / sub-domain) — school logo & colours |
| VPS common app | Parents with children in several VPS schools | Every child linked to the number | `/family` opened through the common client — children grouped by school |

All five call the same module services. A versioned REST API (`/api/{auth|platform|admin|teacher|family}/v1/...`) is exposed for future native (React Native/Expo) apps; the web surfaces call the services directly through Server Components and Server Actions.

### 1.3 Key rules extracted from the document
1. **Five layers of tenant isolation**: token scope → tenant middleware → repository adds `school_id` → **PostgreSQL row-level security** → files/cache/jobs prefixed with `school_id`.
2. A `school_id` in a URL/body is **never trusted alone**; it must match the token.
3. Only two paths read across schools: the **platform console (audited, with a reason)** and the **family service** (only the parent's linked students, each read under that student's own school scope).
4. **Parents never sign up**: importing/admitting a student with a guardian mobile creates the account + link automatically; siblings are detected ("Link as sibling of …?").
5. **Every yearly record carries `session_id`** next to `school_id`; closed sessions are read-only (`session.edit_closed` + audit to change).
6. **Modules own their tables**, talk only through the **core** (spine, people, calendar) and **events via an outbox** written in the same transaction.
7. **Each school switches modules on/off** (`school_modules`); a disabled module answers `MODULE_NOT_ENABLED` and disappears from menus.
8. **Two-step permission check**: *can this person do the action?* (role → permission) and *on which data?* (teacher assignments).
9. API conventions: camelCase JSON, UUIDs, cursor pagination, ISO-8601 dates, one error shape, idempotency keys on submit actions, `X-Client-Id`, `X-App-Version`, `Accept-Language`, `/config` with `minSupportedVersion`/`latestVersion`, `Deprecation`/`Sunset` headers.
10. Security: 15-minute access tokens, one rotating refresh token per device, sign-out-all, OTP rate limits, bcrypt/argon2, signed expiring file links, admin second step + idle logout, audit log, tenant-isolation tests in CI.
11. UX: most common task in **≤ 3 taps**; home screen is **"Today"** cards; **≤ 5 bottom-nav items**; plain school words; **English + Hindi**; large tap targets; empty states explain what will appear; one status colour set (green = present/approved, red = absent/rejected, amber = pending/late); confirm summary on final actions; drafts autosave.

### 1.4 What we add beyond the document: Roles & Permissions management
The document defines the *model* (permission keys, default roles, `roles`/`role_permissions`/`user_roles`). We turn it into a **full feature**:
- A **permission registry** where every module declares its permissions (key, label, description, whether it supports *assigned-only* scope).
- **Per-permission scope**: `school` (all data) or `assigned` (limited by the person's class-/subject-teacher assignments). This is how "Teacher as class teacher" vs "Teacher as subject teacher" works without two roles.
- **Roles screen**: list, create, duplicate, rename, delete custom roles; system roles protected; visual **permission matrix** grouped by module with scope dropdowns.
- **Assign roles to staff** (a person can hold several roles); **effective permissions** preview ("what can Mrs. Sharma do?").
- **Lock-out protection**: the last Principal can never lose `roles.manage`.
- **Platform roles** for the VPS team (Super admin, Onboarding manager, Support agent).
- Every role/permission change is **audited**; UI hides what you can't do, the **server still checks every call**.

### 1.5 Open decisions → defaults we build with (changeable later)

| Decision (doc p.31–32) | Default chosen for the build |
|---|---|
| Fees in first build? | **No** — kept as Module 11 (later phase); the spine leaves room for it. _(Built after Modules 1–10 and the cross-cutting work, as an optional module a school switches on.)_ |
| Teacher app common or branded? | **One common VPS Teacher app** with a school switcher; branding hook kept |
| Separate student login? | **Optional, off by default**; parent sets the student password (admission no. + password) |
| iOS branded apps | Web PWA works everywhere today; native apps are a later phase |
| Attendance daily or period-wise | **Daily** at launch; period-wise is a later phase |
| Who publishes test results | **School setting** (teacher or admin) + optional verify step |
| Admin panel address | **School code on the login page** (works everywhere) + sub-domain mapping supported |
| Leavers' read-only access | School setting, default **365 days** |
| SMS / OTP provider | Provider **adapter**; dev provider prints OTP to the console/UI; MSG91/Twilio adapter later |
| Stack | **Next.js 16 + TypeScript + PostgreSQL 16 + Drizzle ORM** |

---

## 2. Architecture

### 2.1 Modular monolith inside one Next.js app
```
School-ERP/
├─ PLAN.md · PROGRESS.md · README.md
├─ drizzle/                         # generated SQL migrations
├─ scripts/                         # db setup, RLS apply, seed, outbox worker
├─ src/
│  ├─ app/
│  │  ├─ (public)/                  # landing + login screens for every surface
│  │  ├─ platform/                  # Platform console (VPS team)
│  │  ├─ admin/                     # School admin panel
│  │  ├─ teacher/                   # Teacher app (mobile-first PWA)
│  │  ├─ family/                    # Parent / student app (common + branded)
│  │  └─ api/{auth,platform,admin,teacher,family}/v1/…   # versioned REST surfaces
│  ├─ components/ui/                # design-system primitives
│  ├─ components/shell/             # sidebars, top bar, bottom nav, child bar, session picker
│  ├─ lib/                          # utils, i18n (en, hi), formatting, constants
│  └─ server/
│     ├─ db/                        # drizzle client, tenant transaction helper
│     ├─ core/
│     │  ├─ tenancy/   identity/   rbac/   academics/   people/
│     │  ├─ notifications/   files/   events/   audit/   platform/   settings/
│     └─ modules/
│        ├─ attendance/  assessments/  marks/  diary/  timetable/
│        ├─ announcements/  requests/  calendar/  fees/
│        └─ each: schema.ts · service.ts (only public entry) · permissions.ts · events.ts · actions.ts
└─ tests/  (unit · isolation · e2e)
```

### 2.2 Tenant isolation (five layers, as the document requires)
1. **Token scope** — JWT carries `scope: { kind: 'school', schoolId } | { kind: 'family', clientId, studentIds } | { kind: 'platform' }`.
2. **Tenant context** — `getContext()` derives the school from the token only; any `schoolId` in input must equal it.
3. **Repository layer** — every school-owned query runs inside `withTenant(ctx, tx => …)` and adds `school_id = ctx.schoolId`.
4. **PostgreSQL RLS** — `ENABLE` + `FORCE ROW LEVEL SECURITY` on *every* table that has a `school_id` column (applied automatically by `scripts/rls.sql`); policy compares to `current_setting('app.school_id')`. App connects as the non-owner role `vps_app`; a forgotten filter returns nothing.
5. **Files / cache / jobs** — files stored under `storage/{school_id}/…`, served by HMAC-signed links that expire; outbox rows and cache keys carry `school_id`.

### 2.3 Events & notifications
`emit(tx, 'StudentMarkedAbsent', payload)` writes to `outbox_events` **in the same transaction**. After commit the dispatcher runs registered handlers (in-process), and `npm run worker` / `/api/internal/outbox` drains anything left. All alerts leave through **one Notifications service** (in-app inbox now; push/SMS adapters; daily digest; templates; en/hi).

### 2.4 Auth model
- `users` is global (one row per mobile). Links: `school_memberships` (staff) and `guardian_links` (parent ↔ student).
- `app_clients`: `vps-platform`, `vps-admin`, `vps-teacher`, `vps-family-common`, plus one `family-{schoolCode}` per branded app — each mapped to one school or "all schools", with `minSupportedVersion`.
- Access JWT 15 min + **rotating refresh token per device** (hashed in DB). Web uses httpOnly cookies refreshed by `proxy.ts`; API uses `Authorization: Bearer`.

### 2.5 Design system (premium, simple)
- **Geist** typeface (+ Noto Sans Devanagari for Hindi), soft neutral surfaces, one accent colour that **each school can override with its brand colour**.
- Status colours everywhere: **green** present/approved · **red** absent/rejected · **amber** pending/late · **blue** info.
- Admin/platform: grouped left sidebar (Students, Staff, Academics, Communication, Reports, Settings), global search / ⌘K command palette, session picker, notification bell.
- Teacher/family: phone-first column, **Today** cards, bottom nav (≤ 5), child bar (sibling switch), big tap targets, friendly empty states, skeleton loaders, light/dark themes.

### 2.6 Quality gates (every module)
- [ ] `npm run typecheck` and `npm run lint` clean
- [ ] Unit tests for services; **tenant-isolation test** (School A token never reaches School B) for every new school-owned table/endpoint
- [ ] Permission checks on every server action and API route
- [ ] Empty, loading and error states for every screen; mobile check for teacher/family screens
- [ ] `PROGRESS.md` updated (done / pending / decisions)

---

## 3. The 10 modules (build order)

Each module is independently shippable and builds on the ones before it. Modules 1–3 are the **foundation**; 4–6 put a real school on the system; 7–10 are the daily-life and academic features.

```
 1 Foundation ─┬─ 2 Identity & Auth ─┬─ 3 Roles & Permissions ─┬─ 4 Platform & Onboarding
               │                      │                          ├─ 5 Academic Spine & Sessions
               │                      │                          └─ 6 People (students/staff/guardians)
               │                      └──────────────────────────────┬─ 7 Calendar & Attendance
               │                                                     ├─ 8 Timetable & Diary
               │                                                     ├─ 9 Tests, Exams, Marks & Report cards
               └─────────────────────────────────────────────────────└─ 10 Announcements, Requests & Notification centre
 (11 Fees — later phase; built last, on the same spine)
```

---

### Module 1 — Project Foundation, Multi-tenant Core & Design System
**Goal:** a running Next.js app with the database, tenant isolation, events, audit, files and a premium UI kit that every later module reuses.
**Doc refs:** Overview, Multi-tenancy model, Five layers, Backend layout, Module rules, API conventions, Guard rails, Security.

Checklist
- [x] Next.js 16 + TypeScript (strict) + Tailwind 4 + ESLint; path aliases; `.env.example`
- [x] PostgreSQL setup script: database, owner role, **non-owner app role `vps_app`**
- [x] Drizzle ORM config, migrations folder, `db:generate` / `db:migrate` / `db:rls` / `db:seed` scripts
- [x] Platform tables: `schools`, `school_modules`, `plans`, `app_clients`
- [x] `withTenant(ctx, fn)` transaction helper setting `app.school_id`, `app.user_id`, `app.platform`
- [x] Auto-RLS script: enable + force RLS and `tenant_isolation` policy on every table with `school_id`
- [x] Events core: `outbox_events`, `emit()`, handler registry, dispatcher, worker script
- [x] Audit core: `audit_logs` (who, what, entity, before, after, reason, ip, when) + `audit()` helper
- [x] Files core: local storage under `storage/{schoolId}/…`, HMAC signed URLs with expiry, download route
- [x] Settings core: `school_settings` key/value with typed defaults
- [x] API toolkit: error shape `{ error: { code, message } }`, zod validation, cursor pagination, idempotency keys table, version headers, `Deprecation`/`Sunset` support
- [x] Module registry (`module key`, name, icon, permissions, menu entries, default on/off)
- [x] Design system: tokens (light/dark, school brand colour), Button, Input, Select, Textarea, Checkbox, Switch, Badge, Card, Dialog, Sheet, Dropdown, Tabs, Table, Avatar, Tooltip, Toast, Skeleton, EmptyState, StatCard, Progress, Command palette
- [x] Shells: AdminShell (sidebar + top bar), MobileShell (header + bottom nav), PublicShell
- [x] Landing page with surface chooser
- [x] i18n scaffolding (English + Hindi dictionaries) — `src/lib/i18n` (typed `en`/`hi`, `translator()`, `useT()`)
- [x] README with local setup

Acceptance: app boots, migrations + RLS apply, a raw query without tenant context returns 0 rows for a school-owned table, UI kit demo looks premium in light & dark.

---

### Module 2 — Identity, Login & App Scope
**Goal:** one account per mobile number; every surface can log in; tokens are scoped to the calling app.
**Doc refs:** Identity, login & app scope; Login methods; What each app shows; Sibling switch; Edge cases; Security.

Checklist
- [x] Tables: `users`, `devices`, `refresh_tokens`, `otp_codes`, `school_memberships`, `guardian_links` (core), `login_attempts`
- [x] OTP service: 6-digit, hashed, 5-minute expiry, max attempts, rate limit per number & per IP; provider adapter (dev console provider)
- [x] Password hashing (bcrypt) + password login (admin: username/email; teacher: employee ID)
- [x] Access JWT (15 min) + rotating refresh token per device; reuse detection revokes the family of tokens
- [x] Scope builder: collects user links, keeps only what the `app_client` allows, issues the token (School A token can never contain a School B student)
- [x] `proxy.ts` refreshes web cookies transparently; surface guards (`requireAdmin`, `requireTeacher`, `requireFamily`, `requirePlatform`)
- [x] Login screens: Admin (school code + username/email + password → OTP second step), Teacher (mobile + OTP or employee ID + password), Parent (mobile + OTP; common vs branded client), Platform (email + password + OTP)
- [x] "This number is not registered with School A. Please contact the school office." message
- [x] Teacher school switcher (one account, two memberships)
- [x] Family child bar: photo, name, class; grouped by school in the common app; remembers last child
- [x] Admin idle auto-logout; "Sign out of all devices"
- [x] Mobile-number change revokes sessions (OTP to the new number; built with Module 6 profile edits)
- [x] Optional student login (admission no. + password set by parent) — school setting, default off _(the school picks the classes: 6, 9 or 11 and up, or every class; a parent sets, changes or turns off the password on the child's profile, and the office can turn it off; the student sees only their own record, read-only, with no notices or requests; checked again at every refresh)_
- [x] REST: `POST /api/auth/v1/otp/send`, `POST /api/auth/v1/otp/verify`, `POST /api/auth/v1/password/login`, `POST /api/auth/v1/token/refresh`, `POST /api/auth/v1/logout`, `GET /api/{surface}/v1/config`
- [x] Audit logins

Acceptance: a parent with a child in School A and one in School B sees both in the common app, only one in each branded app.

---

### Module 3 — Roles & Permissions (RBAC)  ★ added feature
**Goal:** role-based access with assignment scope, fully manageable from the admin panel.
**Doc refs:** Roles & permissions; Roles; Permission matrix; How it is stored and extended.

Checklist
- [x] Permission registry: each module declares `{ key, label, description, supportsAssignedScope }` in its `permissions.ts`
- [x] Tables: `roles` (school, name, description, system/custom, colour), `role_permissions` (role, key, scope `school|assigned`), `user_roles` (user, school, role)
- [x] Default roles seeded per school: **Principal**, **School admin**, **Teacher**, **Office staff**, (**Accountant** placeholder for fees, filled in by Module 11); Parent & Student shown as fixed implicit roles
- [x] Permission engine: `can(ctx, key, target?)` → role check + assignment check (`class_teacher`, `subject_teacher`, `any_teacher` rules); cached per request
- [x] `requirePermission()` for server actions/API; `<Can>` component and menu filtering
- [x] Roles page: list with member counts, create / duplicate / edit / delete custom role, colour tag
- [x] Permission matrix editor grouped by module with toggles + scope dropdown, "select all in module", search
- [x] Assign roles to staff (multi-role), effective-permissions preview per person
- [x] Lock-out guard: last Principal keeps `roles.manage`; system roles cannot be deleted
- [x] Platform roles: Super admin, Onboarding manager, Support agent
- [x] Audit every role change
- [x] Tests: default matrix from the document (class teacher vs subject teacher vs admin vs principal)

Acceptance: the permission matrix on doc p.9–10 is reproduced exactly by the seeded roles; a custom "Exam coordinator" role can be built in the UI and works immediately.

---

### Module 4 — Platform Console & New-School Onboarding
**Goal:** the VPS team creates a school; the school completes a guided setup checklist.
**Doc refs:** New school onboarding (Stage 1 & 2); Platform console; Cross-school rules; School-branded app builds.

Checklist
- [x] Platform dashboard: schools count, active users, modules usage, recent activity
- [x] Schools list with search/filter/status; school detail page
- [x] Create-school wizard: name, short code, board, address, contact, time zone, logo, brand colours → plan & modules → first Principal (credentials via SMS/email adapter) → app clients (admin sub-domain, branded app config, common-app listing) → seed defaults (roles, grading scale, attendance statuses, request types, notification templates)
- [x] Plans (Starter / Standard / Premium) with module bundles; per-school module switches
- [x] App clients registry (client ID, type, school, min/latest version)
- [x] **Audited support access**: open a school's data only with a reason; time-boxed; written to audit log
- [x] Suspend / reactivate school; full data export of a school (ZIP of CSVs and files) and deletion on the school's request _(cross-cutting, see §4)_
- [x] Stage 2 **setup checklist** on admin dashboard with progress bar; required steps block "Go live"
- [x] Go live: welcome messages to parents & teachers (notification adapter)
- [x] Platform audit log viewer

Acceptance: a new school can be created end-to-end and its Principal can log in and see the checklist.

---

### Module 5 — Academic Spine & Sessions
**Goal:** school → session → class → section/subject → enrollment → teacher assignment.
**Doc refs:** Academic sessions & the academic spine; Rules for session-wise data; Year-end rollover.

Checklist
- [x] Tables: `academic_sessions`, `classes`, `sections`, `subjects`, `enrollments`, `teacher_assignments`
- [x] Sessions page: create (e.g. 2027-28, 1 Apr–31 Mar), statuses upcoming/current/closed, one current per school, "Make current" (raises `SessionMadeCurrent`)
- [x] Session picker in admin app; past sessions read-only; `session.edit_closed` + audit
- [x] Session picker in the parent app: each past year the child was in, read-only _(year chip on Results, Attendance, Diary and Notices, and More → School year; the app always opens in this year; `?session=` on the parent REST endpoints, years listed in `GET /api/family/v1/me/children`)_
- [x] Classes (Nursery → 12, display order) — bulk "add standard classes"
- [x] Sections per class per session (A, B, C…) with class teacher
- [x] Subjects per class per session (name, code, colour) — copy subjects to other classes
- [x] Teacher assignments: class teacher per section; subject teacher per subject per section; matrix view
- [x] Enrollment service: one active enrollment per student per session; mid-year section change closes old, opens new; `StudentEnrolled` / `StudentLeft` events
- [x] Year-end rollover wizard: create upcoming session → copy classes/sections/subjects/bell schedule → promotion screen per section (Promote / Detained / Left / TC) → roll numbers (alphabetical or previous order) → copy assignments as draft → Make current _(bell schedules and draft timetables plug in through `registerRolloverCopier`, Module 8)_
- [x] Tests: closed session blocks writes; isolation

Acceptance: a school can run 2026-27, roll over to 2027-28, and still read 2026-27 data.

---

### Module 6 — People: Students, Staff & Guardians
**Goal:** profiles, admissions, Excel import and family linking.
**Doc refs:** Profile module; Stage 2 steps 4–5; One account, many links; Sibling switch; Privacy.

Checklist
- [x] Tables: `students` (admission no. unique per school, name, DOB, gender, photo, address, blood group, status, soft delete), `staff` (user, employee no., designation, qualifications, joining date, status), `student_documents`
- [x] Students list: search by name / admission no. / mobile, filters (class, section, status), bulk actions, Excel export
- [x] Admit student form: details → enrollment (class, section, roll no.) → guardians (relation, mobile, primary); **"Link as sibling of …?"** when the guardian number already exists
- [x] Auto-create parent account + `guardian_links` from guardian mobile
- [x] Student profile page: overview, guardians, class history by session, documents, attendance/marks summary tabs (filled by later modules)
- [x] Staff list / add / edit / deactivate; creates `users` + `school_memberships` + default Teacher role
- [x] **Excel import with preview** (students & staff): template download, upload, validation (duplicate admission nos., missing mobiles, unknown classes/sections), fix-up preview, commit
- [x] Guardian management: add/remove guardian, change mobile (OTP-verified, sessions revoked), close links when a student leaves (read-only window)
- [x] Teacher self-service: change own photo & contact; everything else via admin
- [x] Parent "Request correction" hook (handled in Module 10)
- [x] Privacy: parents never see other parents' numbers; teachers see guardian contacts only for own sections (school setting can hide)
- [x] Family app: child profile screen; Teacher app: own profile + students of own sections

Acceptance: importing a 40-row Excel sheet creates students, enrollments, parent accounts and sibling links with a clean preview.

---

### Module 7 — Academic Calendar & Attendance
**Goal:** working days from the calendar; attendance in under a minute.
**Doc refs:** Attendance; Academic calendar; Events (HolidayAdded, StudentMarkedAbsent, LeaveApproved).

Checklist
- [x] Tables: `calendar_events` (type holiday/event/exam/test/PTM, start, end, audience), `attendance_records` (section, student, date unique, status P/A/L/LV, marked by, marked at)
- [x] Calendar admin: month + list views, add/edit holidays, events, PTMs; colour by type; `HolidayAdded` event
- [x] Calendar view for teachers & parents (month + list), upcoming tests/exams from events (tests via `TestScheduled`; exam papers arrive with `DateSheetPublished` in Module 9)
- [x] Teacher home card "Mark attendance: 7-B" until done
- [x] Marking screen: everyone **Present** by default; tap = Absent, second tap = Late, third = Leave; counters; submit shows summary to confirm
- [x] Rules: once per section per day; holidays block marking; approved leaves pre-fill **Leave**; teacher can edit until end of day, then admin only (audited)
- [x] Offline-tolerant marking (local draft + retry with idempotency key)
- [x] `StudentMarkedAbsent` → guardians notified the same day
- [x] Admin: today's attendance % dashboard tile, section-wise daily status, edit past days (audited), monthly register report, defaulters list, export
- [x] Parent: month calendar coloured by status + session attendance % (holidays excluded)
- [x] REST: `GET/PUT /api/teacher/v1/sections/{id}/attendance/{date}`, `GET /api/family/v1/students/{id}/attendance?month=`

Acceptance: the "One day, end to end" steps 1–2 work exactly as written in the document. ✅ (`tests/attendance.test.ts`; also checked in the browser)

---

### Module 8 — Timetable & Diary
**Goal:** bell schedules, a clash-checked timetable grid, and homework/classwork diary.
**Doc refs:** Timetable; Diary; DiaryPosted event.

Checklist
- [x] Tables: `bell_schedules`, `bell_periods` (period no., start, end, break), `timetable_slots` (section, day, period, subject, teacher), `diary_entries` (section, subject, date, type Homework/Classwork/Note, text, attachments, due date, posted by), `diary_seen` _(plus `diary_attachments` and `diary_digests`)_
- [x] Bell schedule editor per session (periods, timings, breaks; junior/senior wings) _(the first schedule is the main one; others list their classes)_
- [x] Timetable grid per section (day × period) with subject + teacher pickers; **clash check** (teacher in two sections same period); copy day/section _(clashes are checked by clock time, so they also work across wings with different bells. Copy a day to other days is built; copying one section onto another is not, because every lesson would clash with the same teacher. Rollover copies whole timetables into next year.)_
- [x] Teacher "My timetable" assembled across sections; today's periods on home
- [x] Parent: child's class timetable; today's subjects on home
- [x] Diary: teacher posts for own section/subject (photo/PDF attachments via signed links), class teacher general note; edit/delete own
- [x] Parent diary by date grouped by subject; "Seen" acknowledgement (optional)
- [x] `DiaryPosted` → daily digest at school-set time _(posts made after the digest are sent straight away)_
- [x] Admin diary monitor across sections
- [x] REST: `GET /api/teacher/v1/me/today`, `GET /api/family/v1/students/{id}/diary?date=` _(plus `POST …/diary/seen`)_

Acceptance: placing a teacher in two sections in the same period is blocked with a clear message. ✅ (`tests/timetable-diary.test.ts`; also checked in the browser)

---

### Module 9 — Tests, Exams, Marks & Report Cards
**Goal:** one marks pipeline for tests and exam papers, through publishing and PDF report cards.
**Doc refs:** Test; Exam; Marks; TestScheduled, DateSheetPublished, ResultsPublished.

Checklist
- [x] Tables: `exams` (term name, classes, weight, status), `assessments` (type test/exam_paper, exam, subject, section, date, time, max, passing marks, syllabus), `marks` (assessment, student unique, value, flag AB/EX, status draft/submitted/verified/published), `grading_scales` _(the sheet's status lives on the assessment, so a class's marks move together; `marks` keeps value, flag and who entered it)_
- [x] Teacher: create class test for own subject & section → `TestScheduled` (calendar) _(class teachers can set tests in any subject of their class; a test can be planned ahead or recorded up to 60 days after it was held)_
- [x] Admin: create exam term, classes covered, **date sheet** builder (subject, date, time, max, passing), weight; publish → `DateSheetPublished` (calendar + notify) _(quick fill spaces papers N days apart and skips Sundays; a date sheet can be copied to other classes; edits after publishing update the calendar quietly)_
- [x] Marks entry grid: student list with max marks, AB / EX, autosave draft, keyboard-friendly, reject > max; submit when complete _(Enter moves to the next student; a draft made offline is kept on the device and sent when the network is back; marks open on the paper's date)_
- [x] Optional verify step (class teacher / exam coordinator — school setting) _(checkers can send a sheet back with a note)_
- [x] Publish (admin, or teacher for tests per setting) with confirm summary → `ResultsPublished` → notify _(an exam publishes class by class, and only once every paper of the class is ready)_
- [x] After publish: change needs `marks.edit_published`, audited _(a correction needs a reason, and only the families whose marks changed are told)_
- [x] Grading scale editor (marks → grade) _(one scale for the school; the report card format in Settings gives the default)_
- [x] Report card: per-school template (board format), weighted terms, grades, attendance %, printable/downloadable PDF _(each report card adds the session's earlier exams by their weights; AB counts as 0 and EX is left out)_
- [x] Parent: upcoming tests, date sheet, published results, report card download _(tests show the class average; "New results" on home for 14 days)_
- [x] Admin: marks completion tracker per exam/section, results analysis _(plus a marksheet export to Excel and a "Waiting for you" list)_
- [x] REST: `POST /api/admin/v1/exams/{id}/results/publish` _(plus teacher `GET/PUT/POST /api/teacher/v1/assessments…` and family `GET …/results` and `…/reportcards/{examId}` as PDF)_

Acceptance: a half-yearly exam goes from date sheet → marks entry → publish → parent report card. ✅ (`tests/assessments.test.ts`; also checked in the browser with the seeded Half-yearly)

---

### Module 10 — Announcements, Parent Requests & Notification Centre
**Goal:** school ↔ family communication with routing, statuses and one notification pipeline.
**Doc refs:** Announcements; Parent request; Notifications core; LeaveApproved, AnnouncementPublished, ProfileCorrectionApproved.

Checklist
- [x] Tables: `announcements`, `announcement_audiences`, `announcement_reads`; `request_types`, `requests`, `request_comments`; `notifications` (inbox), `notification_templates`, `notification_preferences` _(templates live in code: each alert carries its English and Hindi wording, so there is no `notification_templates` table; `notification_deliveries` logs every push and SMS)_
- [x] Announcement composer: audience (whole school, staff only, parents only, classes, sections, chosen students), title, message, attachment, "Acknowledge" button, schedule time, urgent (SMS fallback per setting) _(one photo or PDF; scheduling up to 60 days ahead; a live preview shows the notice and the phone alert; urgent, whole-school and all-parents sends ask for confirmation)_
- [x] Teacher announcements to own sections/subject sections; staff notices inbox for teachers _(teachers can also pick chosen students from their sections; "From school" and "Sent by me" tabs)_
- [x] Read & acknowledged counts for the sender; school tag in the common app _(the sender sees the children whose parents haven't acknowledged, grouped by class; who a notice reaches is fixed when it is sent)_
- [x] Request types per school (Leave, Profile correction, Certificate, Meeting, General query) with routing rules _(the office can rename, re-route, add and switch off types; types are switched off, never deleted)_
- [x] Parent: raise request in ≤ 3 taps (child → type → short form), track status, comment thread _(leave: "Apply for leave" → Today / Tomorrow chip → reason chip → send; progress steps Sent → Seen → Answered; parents can withdraw until it is decided)_
- [x] Routing: leave/meeting/query → class teacher; certificate/profile → office; reminders when waiting longer than the school limit _(the office is anyone holding `requests.act` school-wide; a class with no class teacher sends everything to the office; one reminder per wait, setting `requests.reminderAfterHours`)_
- [x] Status flow: Submitted → In review → Approved / Rejected / Resolved; parent notified on every change _(a reply from the school moves a new request to In review; a rejection needs a reason)_
- [x] `LeaveApproved` → attendance writes **Leave**; `ProfileCorrectionApproved` → profile updated _(the profile change is audited under the person who approved it; the handler can adjust the corrected value before approving)_
- [x] Notification centre: in-app inbox with deep links to the exact item & child, unread badge, mark all read; push (web-push) & SMS adapters; daily digest job; en/hi templates _(push and SMS go through provider adapters, logged per delivery; push reaches the installed apps by web push (VAPID, encrypted per phone), only phones still signed in and only the app an alert is for, with a home-screen offer and a "This phone" card; native apps' FCM tokens are kept and logged until the FCM key exists; the diary's evening digest from Module 8 is the daily digest; per-person language and mute switches, with absence alerts and urgent notices always coming through)_
- [x] REST: `POST /api/family/v1/students/{id}/requests`, announcements & inbox endpoints _(plus family request detail and replies, `GET …/announcements` and `POST …/announcements/{id}/read`; teacher `GET /api/teacher/v1/requests` and `POST …/{id}/decision`; `GET/POST /api/{surface}/v1/me/notifications` for every app)_

Acceptance: the "One day, end to end" steps 3–6 work exactly as written in the document. ✅ (`tests/communication.test.ts` covers steps 3–4; step 5 is the Module 8 digest test and step 6 the Module 9 date sheet test; also checked in the browser)

---

### Module 11 — Fees (later phase, built after the first build)
**Goal:** every fee type a school charges, collected at the counter or paid in the parent app, with a receipt each time.
**Doc refs:** "Fees (later phase)": fee heads (tuition, transport, admission, exam, late fine), structures per class, concessions, instalments, online payment and receipts; module table: created by admin or accountant, nothing in the teacher app, parents see dues, online payment and receipts, the admin panel has fee structures and collection; "plugs in as one more module on the same spine (student enrollment for a session)".

Checklist
- [x] Tables: `fee_heads`, `fee_structures`, `fee_instalments`, `fee_amounts`, `fee_student_heads`, `fee_concessions`, `fee_student_concessions`, `fee_payments`, `fee_payment_lines`, `fee_fine_waivers`, `fee_receipt_counters`, `fee_orders`, `fee_gateways`, `fee_reminders` (migration 0014; every table has `school_id` and row-level security) _(amounts are whole rupees; dues are worked out from the structure and the payments, never stored)_
- [x] Permissions `fees.view`, `fees.collect`, `fees.manage`, `fees.concession`, `fees.cancel`; the **Accountant** default role (view, collect, manage; concessions and cancelling stay with the principal and school admin unless the school grants them); Fees is a module a school switches on, in the Premium plan _(the teacher app has no fees, as the doc says)_
- [x] Fee heads: tuition, transport, admission, exam and late fine to start with; the office renames, adds and archives them; optional heads (transport) are switched on per student
- [x] Structure per class and session: instalments × heads grid, plan maker (monthly, quarterly, half-yearly, yearly, with the due day), fill across, copy to other classes, publish and unpublish _(amounts already paid can't drop below what was paid; parents are told when a class's structure is published)_
- [x] Concessions: percentage or fixed amount, on chosen heads, given per student per session with a note; audited
- [x] Late fine: none, flat or per day after grace days, with a cap; the office can waive it with a reason (`fees.concession`, audited)
- [x] Collection at the counter: find the student, tick instalments (oldest first), cash, cheque, UPI, card or bank transfer, receipt numbered per school and session (`PREFIX/2026-27/00001`), PDF receipt, parents alerted
- [x] Cancel a receipt (`fees.cancel`, reason required): it keeps its number and shows as cancelled; the dues come back
- [x] Admin screens: overview (collected today and this month, still due, overdue), collect, a student's fee page, receipts (filters, PDF, Excel), dues list (overdue / due / all, by class, Excel, remind chosen families), structures, setup _(the Fees menu shows only when the module is on, each item by its own permission)_
- [x] Online payment: Razorpay with the school's own keys (stored encrypted under `SECRETS_KEY`, never shown again), signed checkout confirmation, a webhook at `/api/webhooks/razorpay/{schoolId}` for payments the phone couldn't confirm, and a reconcile job every 5 minutes; a test gateway for development and the tests (`PAYMENTS_TEST_GATEWAY=on`) _(one payment can never be recorded twice: the order is claimed once, by whichever of the phone, the webhook or the reconcile job gets there first)_
- [x] Parent app: Fees screen (what is overdue or due now, with the fine, Pay; the year's instalments with what each covers; arrears from last year; receipts), receipt screen and PDF, a home card when something is due or overdue, More → Fees; English and Hindi, tour help clip _(parents pay whole instalments, oldest first; a student's own login doesn't see fees)_
- [x] Reminders: before the due date (school setting, default 3 days) and the day after it falls overdue, once each, sent between 9 am and 8 pm school time; the office can remind chosen families from the dues list (once a day each)
- [x] REST (family): `GET /students/{id}/fees`, `GET …/fees/receipts/{receiptId}` and `/pdf`, `POST …/fees/orders` (idempotent), `GET …/fees/orders/{orderId}`, `POST …/fees/orders/{orderId}/confirm`
- [x] Demo data: St. Anthony's with fees on, quarterly structures for every class, concessions, transport for about a quarter of students, 815 receipts; Pooja Nair is the Accountant

Acceptance: a structure is published, a parent sees the dues and pays online, the receipt reaches the parent app and the office's receipt list, and the counter collects the next instalment with a printed receipt. ✅ (`tests/fees.test.ts`, 32 tests; endpoint isolation in `tests/api-isolation.test.ts`; also checked in the browser as the office, a parent and a student)

---

## 4. Cross-cutting checklist (applies across modules)
- [x] English + Hindi for teacher & family surfaces, switchable on the profile screen _(the switch is at the top of More in both apps; the admin panel stays English)_
- [x] Three-screen first-launch tour (teacher & family), and a short help clip on each main screen _(once per person and app, `users.tours_seen`; "Take the tour" under More replays it; `GET/POST /api/{teacher|family}/v1/me/tour`, and `/config` carries `tour.seen`)_
- [x] 4-digit app PIN for daily use after the first login (parent & teacher) _(offered after sign-in; locks after 15 minutes away, enforced at token refresh; five wrong PINs sign the phone out; More → Settings → App lock; `GET/PUT/DELETE /api/{teacher|family}/v1/me/pin`, `POST /api/auth/v1/pin/unlock`)_
- [x] Fingerprint unlock beside the PIN _(WebAuthn with the phone's own sensor; offered after the PIN is set and under App lock; `/api/{teacher|family}/v1/me/fingerprint`, `POST /api/auth/v1/fingerprint/options` and `/unlock`)_
- [x] Excel export on every admin list, and bulk actions _(staff, requests, notices, audit log, calendar, class tests join students, attendance and results; one look via `src/server/core/excel.ts`, each export audited; bulk: staff → add a role, requests → approve leave/certificate/meeting, students → move; one toolbar in `src/components/common/bulk.tsx`)_
- [x] PWA manifest + icons (installable teacher & family apps) _(one manifest per app, a school's own parent app from `?school=CODE`, PNG icons drawn on the server; service worker per app: network-first pages, offline copies and today's registers, the app lock offline, sign-out clears; Install under More)_
- [x] Every notification opens the exact item on the right child _(opening an alert switches the parent app to the child it is about, then opens the item)_
- [x] Privacy notice on a parent's first login (DPDP) — `/family/privacy`, versioned, English and Hindi, audited per school; `GET/POST /api/family/v1/me/privacy`
- [x] Tenant-isolation test suite covering every school-owned table _(database: `tests/tenant-isolation.test.ts`; every REST endpoint with a School A login against School B's ids: `tests/api-isolation.test.ts`, which also fails when a new route isn't covered; both run in CI on every push)_
- [x] Contract-friendly API: zod schemas per endpoint, OpenAPI generation _(`src/server/api/contract` → `openapi/{surface}/v1.json` and `packages/api-client` via `npm run api:spec`; changelog per surface; every test call checked against the spec; `npm run api:check` in CI fails a breaking change; Deprecation/Sunset headers and the admin banner from `src/server/api/versions.ts`)_
- [x] Backups / export of one school's data (ops runbook) _(`docs/RUNBOOK.md`: Indian region, daily encrypted backups with point-in-time restore, restore drills, one-school restore)_
- [x] Full export of one school on request _(admin panel → Settings → School data, or platform console → the school → Export; ZIP of one CSV per table plus every uploaded file, read under the school's own row-level security; 7 days; requests and downloads audited; `npm run ops:export`)_
- [x] Deletion of a school's data on request _(platform console, `platform.schools.delete`: suspended school, code typed, carried out 30 days later by the worker unless cancelled; logins of people at no other school removed; one line kept in the platform log)_
- [x] Breach response process _(runbook §6: contain, CERT-In within 6 hours, tell schools within 24 hours, DPDP notices, review)_

## 5. Mapping to the document's roadmap
| Doc phase | Our modules | Gate |
|---|---|---|
| Phase 0 Foundation | 1, 2, 3, 4, 5, 6 | Isolation tests pass |
| Phase 1 Daily school life | 7, 8, 10 (+ teacher/family shells from 2) | Pilot school runs one month |
| Phase 2 Academics | 9, rollover (5) | One term of results published |
| Phase 3 Scale | Branded native builds, Fees (11) ✅, period attendance, substitution, analytics, self-service linking | — |
