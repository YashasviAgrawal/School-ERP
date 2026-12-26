# School ERP v2 — Build Plan (with checklist)

Source: **School ERP tech plan** (Mohit Goyal, 13 Dec 2026), plus the feature flows of the earlier *System Design & Flow Document* where the tech plan names a module without describing it. Progress and every change are tracked in [`PROGRESS.md`](./PROGRESS.md).

Legend: `[ ]` to do · `[x]` done · _italics_ = how it was done or what changed.

---

## 1. What the tech plan asks for (analysis)

### 1.1 In one paragraph
One TypeScript stack in one monorepo serves every app: a **NestJS + Prisma API** (stateless, one module per feature), a **Next.js school admin panel** (principal and staff, one subdomain per school), a separate **Next.js platform console** (the VPS team only), one **Expo mobile app** whose screens change by role (teacher, student, parent) and which is built either as the common app or as a school's branded app, and a **BullMQ worker** for reminders, PDFs and bulk messages. All of them share **one PostgreSQL database** with `school_id` on every school-owned row and **row-level security**, one Redis and one file store (S3 + CloudFront). It grows from 10 to 50+ schools by adding API copies and a bigger database, never by splitting into services.

### 1.2 The parts (tech plan "Recommended stack", "How the parts connect", "Repo layout")

| Part | Choice | Lives in |
|---|---|---|
| School admin panel | Next.js (App Router) + shadcn/ui | `apps/admin` |
| Platform console | Next.js, a second small app on its own domain | `apps/console` |
| Teacher, student and parent app | React Native + Expo, one app, screens by role | `apps/mobile` (+ `brands/`) |
| API | NestJS + Prisma, guards per route, one module per feature | `apps/api` |
| Worker | BullMQ, same code as the API, separate process | `apps/worker` |
| Database | PostgreSQL, `school_id` everywhere, RLS | `packages/db` (schema, migrations, RLS, seed) |
| Shared validation & types | Zod schemas used by the form **and** the API | `packages/contracts` |
| Typed API client | used by admin, console and mobile | `packages/api-client` |
| Shared web components | shadcn/ui | `packages/ui` |
| Presets | tsconfig, ESLint, Prettier | `packages/config` |
| Ops | Dockerfiles, compose, deploy scripts, env templates | `infra/` |

### 1.3 Rules taken from the tech plan (each becomes a check in a module below)
- **Lock 1 — the school comes from the login, never the request.** The access token carries `school_id` and role; the API never reads a school from a URL, query or body. Platform admins have no school in their token; the console names a school explicitly and **every such access is logged**. A record of another school answers **404, not 403**.
- **Lock 2 — RLS as the safety net.** `FORCE ROW LEVEL SECURITY` on every school-owned table with one policy `school_id = current_setting('app.school_id')::uuid`; a Prisma extension runs `set_config('app.school_id', id, true)` inside each request's transaction (pooler-safe); the API connects as a role **without BYPASSRLS**; migrations run as a separate owner role; platform-wide reports use a separate **read-only** role, from the console only.
- **Lock 3 — tests that try to break in.** One shared suite logs in as School A and requests every resource id of School B: every call must return 404 or an empty list. Runs in CI on every pull request, so a new route without checks fails the build.
- **Schema rules.** `school_id NOT NULL` and first in the main indexes (e.g. `(school_id, class_id, date)`); unique keys include the school (admission number unique per school); global tables (schools, plans, platform users, shared syllabus templates) have no `school_id` and no RLS; UUIDs everywhere.
- **Beyond the database.** S3 keys start `schools/<school_id>/`, apps get short-lived signed URLs only after an access check, uploads go straight to S3 with a signed URL; every BullMQ job and Redis key carries `school_id` and the worker sets the same Postgres context; logs and error reports are tagged with `school_id`. DPDP Act 2023: isolation and a staff access log are a legal need.
- **Logins, roles, permissions.** One `users` table; `memberships (user_id, school_id, role_id)`; `roles (school_id, name)`; `role_permissions`. A parent with children in two schools has two memberships and picks the school after login. Permissions are strings (`fees.collect`, `fees.waive`, `attendance.mark`); each school starts from default roles and its admin can change them but **cannot grant what the school's plan does not include**. `@Permission('fees.waive')` on a route checks role and school in one line; teachers are further limited to their assigned classes in the service layer. 15-minute JWT + rotating refresh token (httpOnly cookie on web, SecureStore on mobile); revoking a refresh token logs a lost phone out. OTP by SMS through an Indian provider with DLT templates. Every sensitive action (fee waiver, marks change, role change) goes to `audit_log` with before/after. Auth is built in-house.

| Role | Scope | Main work | Signs in with |
|---|---|---|---|
| Platform admin | All schools | Onboard schools, create school admins, set plans and modules | Console: email + password + authenticator code |
| School admin | One school | Staff, classes, fee structure, roles | Admin panel: email or phone + password |
| Principal | One school | Reports, approvals, teacher logs, fee recovery view | Admin panel and app |
| Staff (accounts, front office) | One school | Fee collection, admissions, certificates | Admin panel |
| Teacher | One school, own classes | Attendance, daily log, homework, marks | App: phone + OTP or password |
| Student | One school, own record | Timetable, homework, results | App: admission number + password |
| Parent | One or more children | Fees, attendance, notices, results | App: phone + OTP |

- **White-label app.** One Expo codebase; a brand is `apps/mobile/brands/<school-slug>.json` (+ assets): app name, bundle id, icon, splash, colours, school id, update channel. `app.config.ts` reads `APP_BRAND`; a CI script loops over brands; the common app asks for a **school code** on first launch and fetches logo and colours from the API. Each brand has its own over-the-air update channel. Teacher and student apps are **merged** into one role-based app.
- **Notifications.** All sends go through one `notify()` in the worker, which picks the channel by school settings and logs delivery: Expo push, SMS (DLT templates, school name as a variable), WhatsApp Business (Meta Cloud API), and an in-app `notifications` table so nothing is lost when a push fails.
- **Files.** Report cards, fee receipts and exam papers are made as PDFs **in the worker** and stored under the school's folder; S3 lifecycle and versioning.
- **Backups & monitoring.** RDS point-in-time (14 days), nightly `pg_dump` to a second region (90 days), quarterly restore drill, **export one school's data on its own**; Sentry tagged with school and role, uptime check on `/health` and each admin domain, CloudWatch alarms, JSON logs with request id and `school_id` (30 days).
- **Deploy.** GitHub Actions runs type checks, tests and the cross-school tests on every PR; on `main`: Docker images → ECR → Prisma migrations → restart. 10 schools: Docker Compose on one EC2 with Nginx + Let's Encrypt, deployed by SSH; 50+: same images on ECS/ASG behind a load balancer. Domains: `<school>.yourerp.in` per school, or the school's own domain as a paid extra.
- **Moving the live VPS ERP.** Strangler pattern: `/api/v2/*` goes to NestJS, the rest to the old backend; shared JWT during the move; order: schools, users and roles → students, classes, staff → attendance, timetable → syllabus and pacing → fees → teacher log and exams.

### 1.4 Build phases in the tech plan (and where they land here)
| Tech plan phase | Done when (from the plan) | Modules here |
|---|---|---|
| 1 Foundation (must) | A second test school runs beside VPS and the cross-school tests pass | 1, 2, 3 |
| 2 Platform console (must) | A new school is set up in under an hour without touching code | 4 |
| 3 VPS core modules (must) | Students, classes, staff, attendance, timetable, syllabus and pacing on the new API | 5, 7, 8 |
| 4 Fees and fee recovery (high) | Structures, collection, receipts, online payment, recovery analytics, WhatsApp/SMS reminders | 10 |
| 5 Common app + branded builds (high) | A JS fix reaches every brand by an OTA update | 6 (shell) + screens in 7–10 |
| 6 Onboard schools 2–10 (high) | Excel import, support playbook, per-school domains | 4, 5, docs |
| 7 Teacher daily log + exam paper engine (medium) | Behind plan permissions, sold as add-ons | 8, 9 |
| 8 Scale for 50+ (when needed) | LB + second API, separate worker, Multi-AZ, Expo Production | infra docs (cross-cutting) |

### 1.5 Open decisions → defaults we build with (changeable later)
| Open decision (tech plan p.12) | Default for this build |
|---|---|
| Keep NestJS or a lighter framework? | **Keep NestJS** (guards and modules, as recommended) |
| Payment gateway; does money settle to each school? | **Razorpay with each school's own keys**, so money settles to the school; a no-money test gateway for development |
| Which schools buy a branded app? | Brand files are data: **VPS is the first brand**; any school can be added with a JSON file and assets |
| Company domain for per-school panels | Configurable `ADMIN_BASE_DOMAIN` (placeholder `yourerp.in`); custom domains stored per school |
| Which Django parts to retire | Outside this repository; a porting playbook and the `/api/v2` proxy config are provided |

### 1.6 What we add beyond the plan: Roles & Permissions management (kept from the first build)
A role editor in the admin panel (create / clone / rename roles, tick permissions by module, assigned-classes scope for teachers), plan-limited permissions greyed out with "Not in your plan", a lock-out guard (the last school admin can't lose `roles.manage`), and an audit trail of every change.

### 1.7 What this environment can and can't prove
Everything runs and is tested locally: Postgres 16 with RLS, Redis + BullMQ, the API, both Next.js apps, and the Expo app **on the web** (React Native Web) in a headless browser. Things that need outside accounts are built behind adapters with a working local stand-in and documented switches: AWS (S3 → local disk or MinIO with the same signed-URL interface), SMS/WhatsApp/push providers (console adapters that log the exact payload), Razorpay (test gateway), EAS store builds (the brand build script and `app.config.ts` are verified with `expo config`).

---

## 2. Architecture

### 2.1 Request path
```
apps/mobile ─┐                         ┌─► PostgreSQL (school_id + FORCE RLS; roles: owner / app / report_ro)
apps/admin  ─┼─ HTTPS + JWT ─► apps/api ┤
apps/console ┘   /api/v2/*   (stateless)├─► Redis (BullMQ queues, cache; keys carry school_id)
                                         └─► Files (schools/<school_id>/…, signed URLs)
apps/worker ── same modules, sets the same school context ──► notify() → push / SMS / WhatsApp / in-app
```

### 2.2 Tenant context, end to end
1. `AuthGuard` verifies the JWT → `{ sub, sid (school), mid (membership), role, scope: "school" | "platform" }`.
2. `PermissionGuard` reads `@Permission('x.y')` → loads the membership's permission set (cached per request) → 403 when missing, **plan-limited**.
3. `SchoolContext` (request scoped) exposes `db.school(fn)`: an interactive Prisma transaction that first runs `set_config('app.school_id', sid, true)` (and `app.user_id`) and then the service code. Services never take a school id from the client.
4. Lookups by id use `findFirst({ where: { id, schoolId } })` and throw `NotFound` → **404** for another school's record (RLS would hide it anyway).
5. Platform console: `scope: "platform"`, no school; a console call names a school in `X-School-Id`, goes through `PlatformSchoolGuard`, and writes `platform_access_log`.
6. Worker: every job payload has `schoolId`; the processor wraps work in the same `db.school(schoolId, fn)`.

### 2.3 Design system (premium, simple)
Inter + a calm indigo primary, soft shadows, 12–16 px radii, generous spacing, light and dark; shadcn/ui primitives in `packages/ui`; each school's brand colour applied as a CSS variable in the admin panel and as a theme in the mobile app. Mobile: big touch targets, one primary action per screen, bottom tabs per role, skeleton loading, pull to refresh, offline-friendly lists. English and Hindi in the app.

### 2.4 Quality gates (every module)
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` green (Turborepo)
- [ ] Cross-school suite covers every new route (a new route that isn't listed fails the suite)
- [ ] Contracts in `packages/contracts` used by both the form and the API
- [ ] Checked in a real browser (admin/console at 1440 px, mobile web at a phone viewport)
- [ ] `PROGRESS.md` updated, committed and pushed

---

## 3. The 10 modules (build order)

```
1 Foundation ── 2 Multi-school data core ── 3 Identity, roles & permissions ─┬─ 4 Platform console
                                                                              ├─ 5 Academic structure & people
                                                                              └─ 6 Mobile app, notifications & notices
                                                       5 + 6 ─┬─ 7 Attendance & timetable
                                                              ├─ 8 Syllabus, pacing, teacher daily log & homework
                                                              ├─ 9 Exams, marks, report cards & exam paper engine
                                                              └─ 10 Fees & fee recovery
```

### Module 1 — Monorepo foundation, infra & design system
**Goal:** the empty-but-real skeleton every later module builds on. **Plan refs:** Repo layout; Recommended stack; How code gets deployed.
- [x] pnpm workspaces + Turborepo (`build`, `dev`, `lint`, `typecheck`, `test` pipelines, caching)
- [x] `packages/config`: shared tsconfig bases (node, next, react-native), ESLint flat config, Prettier
- [x] `apps/api`: NestJS app, `/api/v2` prefix, `/health` (DB + Redis), config validation with Zod, JSON logs with request id, global error filter (one error shape), helmet/CORS, rate limiting
- [x] `apps/worker`: BullMQ worker process sharing the API's modules, graceful shutdown, a heartbeat job
- [x] `apps/admin` and `apps/console`: Next.js 16 App Router + Tailwind 4 + shadcn/ui from `packages/ui`; premium shells (sidebar, top bar, command search, breadcrumbs), light/dark
- [x] `apps/mobile`: Expo (expo-router) skeleton that runs on web and native; theme tokens shared with the web design
- [x] `packages/ui`: design tokens + shadcn components (button, input, select, dialog, sheet, table, card, badge, tabs, toast, skeleton, empty state, stat card, page header)
- [x] `packages/contracts` and `packages/api-client` skeletons (Zod → types → fetch client with token refresh)
- [x] `infra/`: `docker-compose.yml` (postgres, redis, api, worker, admin, console, nginx), Dockerfiles, `.env` templates, Nginx config with `/api/v2` routing
- [x] GitHub Actions: install, typecheck, lint, test (with Postgres + Redis services), build
Acceptance: `pnpm dev` starts all apps; `/api/v2/health` is green; admin, console and the mobile web app render their shells. ✅ (checked 2026-12-14; Docker images build in CI, as this environment has no Docker daemon)

### Module 2 — Multi-school data core (the three locks)
**Goal:** one database that can't leak between schools. **Plan refs:** Multi-school data; Schema rules; Beyond the database.
- [x] `packages/db`: Prisma 7 schema (driver adapter), migrations, seed; global tables `schools`, `plans`, `plan_modules`, `platform_users`; school tables carry `school_id` first
- [x] Three database roles: owner (migrations), `app` (no BYPASSRLS), `report_ro` (read-only, console reports)
- [x] RLS generator: `FORCE ROW LEVEL SECURITY` + one policy on every table with `school_id`; a check that fails when a school table lacks it
- [x] Prisma school-context extension (`set_config('app.school_id', …, true)` in a transaction) and `db.school(id, fn)` for services; the same in the worker
- [x] Composite foreign keys `(school_id, id)` so a row can't point at another school's row
- [x] `audit_log` (user, school, action, entity, before/after, ip) with a helper used by every sensitive action
- [x] `platform_access_log` for every console visit into a school (`logPlatformVisit`; the console guard that calls it lands with console sign-in in Module 4)
- [x] Files service: keys `schools/<school_id>/…`, signed upload and download URLs after an access check; local-disk driver with the same interface, S3 driver
- [x] Redis key and job helpers that require `school_id`
- [x] Cross-school test harness: two schools, a School A login, and a registry of routes that **must** be listed (unlisted route ⇒ failing test) (two-school database suite and the route registry now; the School A sign-in and per-route probes run from Module 3, when there are tokens)
Acceptance: with RLS on and the app role, a query without a school context returns nothing; the database isolation tests pass. ✅ (checked 2026-12-14)

### Module 3 — Identity, roles & permissions ★ (permissions management is the added feature)
**Goal:** everyone signs in the way the plan says, and every route checks role and school in one line. **Plan refs:** Logins, roles and permissions.
- [x] Tables: `users`, `memberships (user_id, school_id, role_id)`, `roles (school_id, name)`, `role_permissions`, `refresh_tokens` (rotating, device-bound, reuse detection), `otp_codes`, `student_logins`
- [x] Permission registry in `packages/contracts` (module → permissions, plan modules); default roles per school: School admin, Principal, Accountant, Front office, Teacher, Student, Parent
- [x] `@Permission()` + `@Public()` decorators, `AuthGuard`, `PermissionGuard` (plan-limited), teacher class scope helper for services (one global guard does both; `scopeOf()` gives "all" or "own classes", and Module 5's assignments give it the classes)
- [x] Sign-in flows: staff email/phone + password; teacher phone + OTP or password; parent phone + OTP; student admission number + password; platform admin email + password + **TOTP** (authenticator) (API and the admin panel; the app's screens in part 4, the console's in Module 4)
- [x] 15-min access JWT + rotating refresh (httpOnly cookie on web, SecureStore on mobile), sign out, sign out everywhere, revoke a lost phone
- [x] School picker for people with several memberships (parent in two schools, teacher in two schools), and switching school without signing in again
- [x] App clients enforced on the server: each app build's brand is registered in `app_clients` with one school or every school; a sign-in keeps only the places its app may reach (token, renewal, switcher, Link a child, push), and an app no one registered signs no one in (added 2026-12-24, B1)
- [x] OTP via the SMS adapter with a DLT template id; resend limits; lockouts
- [x] Admin panel: sign-in pages, role list, role editor (permissions by module; plan-limited ones disabled), assign roles to staff, audit log viewer with filters
- [x] Lock-out guard: the last School admin keeps `roles.manage`
- [x] App: sign-in for each role (parent and teacher by SMS code, teacher by password, student by school code and admission number), school picker, secure token storage, signed-in home (SecureStore on phones; the web build leaves the refresh token to the httpOnly cookie)
Acceptance: each of the seven roles signs in with its own method; a teacher sees only assigned classes; a role change is audited with before/after. ✅ (checked 2026-12-14: school admin, principal, accountant and front office in the admin panel; parent by SMS code with the school picker, teacher by password, student by school code and admission number, and staff in the app; the class scope is in the guard and the role editor, and gets its classes from Module 5's assignments; role and access changes are in the audit log with before/after)

### Module 4 — Platform console (onboarding, plans, brands)
**Goal:** "a new school can be set up in under an hour without touching code". **Plan refs:** Platform console phase; Lock 1 (console access logging); White-label apps; Domains.
- [x] Console sign-in (email + password + TOTP), platform roles (Super admin, Onboarding, Support); a new team member gets a temporary password and an authenticator QR, and must choose their own password first
- [x] Schools: create (name, code, slug, board, address, time zone), status (trial / active / suspended / archived), plan and enabled modules, brand (logo, colours, app name), admin domain and custom domain (time zone is Asia/Kolkata unless the API is given another; the wizard suggests the code and address from the name and checks both while typing)
- [x] Create the school's first admin account (invite link or temporary password): a temporary password shown once, with a message to pass on; the admin must choose their own at first sign-in
- [x] Plans: modules and limits; changing a plan trims permissions it no longer covers (the dialog lists what switches off and on; moving back restores the grants)
- [x] Onboarding checklist per school (classes, staff, students, fees…), filled by the modules as they land (school details, brand, plan, first admin, first sign-in, staff, roles today; later modules add theirs)
- [x] Support access: view a school read-only with a reason, logged in `platform_access_log`, visible to the school (Admins, Support view and Export ask for a reason once per school per tab session; the school's Audit log has a Platform visits tab; repeated looks for one reason are shown as one entry, every row still kept)
- [x] All-schools reports through the read-only role (students, active users, fee totals) (students, staff, parents, active users in the last 7 days and schools by status and size; fee totals join when Fees lands)
- [x] Export one school's data (ZIP of CSVs + files) for a school that leaves or asks (a worker job; one CSV per table without secrets, people.csv, files, README; kept 7 days)
- [x] The school's admin panel at its own address: `<slug>` (or its custom domain) shows the school's name, logo and colour on sign-in
- [x] Register the school's app clients (onboarding Stage 1 step 4): **Apps** in the console registers a school's own app with the school it reaches, changes it, or takes it off the list; each app's card says which school it reaches (added 2026-12-24, B1)
Acceptance: from an empty database, a new school with its admin, plan and brand is live in minutes; its admin signs in to `<slug>` admin panel. ✅ (checked 2026-12-14 in the browser: console sign-in with an authenticator code; the five-step wizard creates a school with its plan, colour and first admin in about a minute; it is taken live, its plan changed and a logo uploaded; the admin signs in at `http://<slug>.localhost:3000` with the school's name and logo, is made to choose a password, and sees every console visit in the Audit log's Platform visits tab; a new console member signs in with the QR's code and chooses a password; a data export is made by the worker and downloaded)

### Module 5 — Academic structure & people
**Goal:** a real school on the system. **Plan refs:** Move order "students, classes and staff"; Staff "admissions, certificates"; Onboard schools 2–10 "data import from Excel".
- [x] Sessions (academic years), classes, sections, subjects per class, teacher assignments (class teacher / subject teacher) — drives the teacher class scope (API, seed and the console checklist; a teacher's own sections come from `assignedSectionIds()`; the screens come with the admin screens item)
- [x] Students: admission (front office), profile, guardians (parents linked by phone), documents, photo, status (active / left / TC) (API; TC status comes with certificates)
- [x] Staff: profile, designation, login, roles (API; a role beyond the adder's own permissions needs "Manage roles")
- [x] Excel import with a template, row-level validation preview and an error report (students, staff, guardians) (API: the template with drop-down lists and the year's classes, the school's own column names and CSV, every row checked against the school and the file, fixes in place, an import in one transaction, the rows to fix as a workbook; the screen comes with the admin screens item)
- [x] Certificates: bonafide, transfer (TC), character — numbered, PDF from the worker, audited (API and the PDF on the school's letterhead; a TC marks the student as gone; a cancelled certificate is stamped CANCELLED)
- [x] Year rollover: promote, detain, leave; copy classes, subjects, assignments (API: set up next year, decide per student with defaults per section, change or take back a decision, close the year)
- [x] Admin screens: lists with search, filters, bulk actions, Excel export; student and staff profiles (classes and subjects, students with admission and profile, staff with add and profile, certificates, Excel import with a row-by-row preview, year-end promotion, and the audit log's sentences)
Acceptance: import 40 students from the template, assign a class teacher, issue a bonafide certificate as PDF. ✅ Checked in a browser on 2026-12-15 (see PROGRESS.md).

### Module 6 — Mobile app (common + branded), notifications & notices
**Goal:** one app for teachers, students and parents, and one way to tell people things. **Plan refs:** White-label mobile apps; Notifications.
- [x] Expo app with expo-router: school code screen (common app) or a fixed school (brand), role-based tabs after login (teacher / student / parent), child switcher for parents, school switcher (tabs Home (Today for teachers), Notices, Alerts and Account with unread badges; the parent's child switcher is kept on the phone; `GET /my/children`)
- [x] Brands: `apps/mobile/brands/<slug>.json` + assets; `app.config.ts` reads `APP_BRAND`; `scripts/build-brands` loops over brands; update channel per brand; VPS is the first brand (`scripts/build-brands.mjs` with `--only`, `--platform`, `--profile` and `--dry-run`; `eas.json`; a manual "Mobile release" workflow; CI dry-runs the loop)
- [x] Secure token storage (SecureStore; web fallback), refresh rotation, sign out (since Module 3; signing out now also forgets the phone's push token)
- [x] `notify()` in the worker: channel by school settings — Expo push, SMS (DLT template), WhatsApp (Cloud API template), in-app `notifications`; delivery log per message (inbox rows first, then a queued job; per kind never / only without the app / everyone; the plan's monthly SMS limit; console drivers for development)
- [x] Device registration (Expo push token) and preferences (mute categories; urgent always on) (a phone belongs to whoever signed in last; a branded app only gets its own school's pushes)
- [x] Notices: admin composes for whole school / classes / sections / staff, optional acknowledgement, attachments, schedule; app inbox with read receipts (admin panel and, for teachers, the app; teachers only to their own sections; read and acknowledged by group and section; a scheduled notice whose job was lost is sent by a sweep every minute)
- [x] English and Hindi in the app (from the phone's language at first; switchable on the welcome screen and in Account)
Acceptance: a notice reaches a parent's app inbox and (logged) push; the VPS brand config resolves with `APP_BRAND=vps`. ✅ Checked on 2026-12-15 (see PROGRESS.md): an admin's notice to 6 A reached the parent's inbox and the worker logged its push (delivery `sent`); in a browser the parent signed in with an SMS code, switched child, read and acknowledged a notice, muted and unmuted a category and used the app in Hindi, and a teacher wrote to 6 A from the app and watched it being read; `APP_BRAND=vps npx expo config` resolves as VPS School (`in.yourerp.vps`) with expo-notifications in its colour.

### Module 7 — Attendance & timetable
**Plan refs:** Move order "attendance and timetable"; Teacher "attendance"; Parent "attendance"; Student "timetable".
- [x] Bell schedules (wings), timetable grid per section with a clash check by clock time, teacher's week
- [x] Daily attendance: class teacher marks in the app (all present by default, tap to absent/late/leave), edit until end of day, admin edits later (audited), holidays block marking
- [x] Parent alert for an absence the same day (`notify()`), monthly calendar for parents and students (sent five minutes after marking, so a slip can be put right first)
- [x] Attendance reports and Excel export; today's dashboard for the principal
- [x] Indexes `(school_id, section_id, date)`
Acceptance: a teacher marks 7-B in the app; the absent child's parent gets the alert; the student sees today's timetable. ✅ Checked on 2026-12-16 (see PROGRESS.md) with 6 A, the class of the demo family: the class teacher marked the register on her phone with an absence and a late arrival, the worker sent the parent's alert five minutes later, the parent saw it with the month's calendar, and the student opened today's timetable.

### Module 8 — Syllabus, pacing, teacher daily log & homework
**Plan refs:** "syllabus and pacing"; "teacher daily log"; shared syllabus templates are global tables.
- [x] Global syllabus templates (board/class/subject → units → chapters → topics), no `school_id`; a school adopts a template and adjusts its own copy
- [x] Pacing plan per class and subject: planned weeks per chapter; progress from the daily log; "ahead / on track / behind" per section
- [x] Teacher daily log in the app: per period taught — chapter/topic covered, notes, homework given; principal's view of logs and missing logs
- [x] Homework for students and parents (from the log or on its own), with attachments
- [x] Sold as an add-on: behind the `syllabus` and `homework` plan modules (the plan's "teacher log": "Teacher daily log and homework")
Acceptance: a teacher logs a lesson that completes a topic; pacing moves; the parent sees the homework.

### Module 9 — Exams, marks, report cards & exam paper engine
**Plan refs:** "exams"; Teacher "marks"; Student/Parent "results"; "report cards … as PDFs in the worker"; "exam paper engine".
- [x] Exams and terms, date sheet, max marks and weightages, grading scale
- [x] Marks entry per subject (teacher), check step, publish; every change after publishing audited
- [x] Report cards generated as PDFs in the worker, stored under the school's folder, downloadable in the app
- [x] Exam paper engine: question bank by chapter/topic (type, marks, difficulty), paper blueprint, generate paper + answer key PDFs in the worker
- [x] Results in the app for students and parents
Acceptance: half-yearly marks entered, published, report card PDF downloaded by a parent; a paper is generated from a blueprint. ✅ Checked on 2026-12-16 (see PROGRESS.md): the maths teacher entered 6 A's Half-yearly marks on her phone and sent them for checking, the principal checked them and published Class 6's results in the admin panel, the worker made 23 report cards, Aarav's father opened "Half-yearly results are out" in the app and downloaded the report card PDF, and the teacher made a paper and its answer key from the Half-yearly pattern blueprint.

### Module 10 — Fees & fee recovery
**Plan refs:** Phase 4 "fee structures, collection, receipts, online payment, the recovery analytics you designed, and WhatsApp and SMS reminders"; permissions `fees.collect`, `fees.waive`.
- [x] Fee heads, structures per class and session, instalments, concessions, late fine
- [x] Counter collection (cash, cheque, UPI, card), numbered receipts as PDFs in the worker, cancel with reason, fine waiver (`fees.waive`, audited)
- [x] Online payment in the app: Razorpay with the school's own keys (money settles to the school), webhook, reconcile job; test gateway for development
- [x] Fee recovery analytics for the principal: collected vs due, ageing buckets, class-wise and defaulter lists, trend
- [x] Reminders through the worker: before due and when overdue, by WhatsApp and SMS templates, with a per-family limit
- [x] Parent app: dues, pay, receipts
Acceptance: a parent pays online and gets the receipt; the counter collects with a PDF receipt; the recovery dashboard and a WhatsApp reminder run. ✅ Checked on 2026-12-21 (see PROGRESS.md): Aarav's father paid the overdue October–December quarter (₹12,000) in the app through the test gateway, came back to "Payment received", opened receipt R/2026-27/00108 as a PDF and got it on WhatsApp; the accountant took Kunal Jain's quarter in cash at the counter and printed receipt R/2026-27/00109; the principal's recovery dashboard showed 83.3% of what has fallen due collected, 19 families behind and the month-by-month chart; and a reminder from the dues list reached Kavya Choudhary's father on WhatsApp.

---

## 4. Cross-cutting checklist
- [x] Cross-school test suite in CI covering every route (Lock 3)
- [x] Sentry hooks (API, admin, mobile) tagged with `school_id` and role — behind `SENTRY_DSN` (API 500s and worker jobs on their last try; the admin panel and console behind `NEXT_PUBLIC_SENTRY_DSN`; the app behind `EXPO_PUBLIC_SENTRY_DSN`, with source maps uploaded by store builds; errors only, never the person)
- [x] Structured JSON logs with request id and `school_id`
- [x] `/api/v2/health` for the uptime check
- [x] Backups runbook: RDS PITR 14 days, nightly `pg_dump` to a second region (90 days), quarterly restore drill, one-school export — `infra/backup/` (dump as the read-only `erp_backup` role, row counts checked, checksum, upload; the drill restores the latest into staging and compares), `docs/operations.md` section 4
- [x] Deploy: Docker images, compose on one EC2 with Nginx + Let's Encrypt, GitHub Actions deploy by SSH; 50+ schools path documented — `.github/workflows/deploy.yml` (only changed parts, staging then production), `infra/deploy/` (production and staging stacks, the edge with a wildcard certificate and automatic ones for schools' own domains, `deploy.sh` with health wait and rollback), `docs/operations.md`
- [x] Porting playbook for moving the live VPS ERP (`/api/v2` proxy, shared JWT, module order) — `docs/porting.md`
- [x] DPDP: privacy notice on first parent login, staff access log, data export and deletion on request
- [x] Onboarding schools 2–10 (phase 6): setting a school up in an hour, a training sheet per role and the support playbook — `docs/onboarding.md`; the school answers forgotten passwords itself (Team access for staff, an SMS code in My profile, a student's App sign-in on their profile)
- [x] Drafts save automatically (the design's rule for every screen): what is typed and not sent stays on the phone or in the browser until it is sent: the app's mark sheet, daily log, diary post, notice and parent request; the admin panel's notice and mark sheet. Marks come back only where the school's mark hasn't changed since; signing out clears them
- [x] Announcements to chosen students (the design's audiences: "the whole school, staff only, parents only, chosen classes or sections, or chosen students"): **Pick students** in the admin panel finds students by name or admission number; their parents (and the students with their own sign-in) get the notice, named in the audience
- [x] In the common app each alert is tagged with its school (the design: "In the common app, each announcement is tagged with its school."): a push starts with the school's name and carries the school, a tap on one from another school switches the app there first, and a notice names its school
- [x] Every alert opens the exact item it is about, on the right child (the design's rule): absence and missed-period alerts open the child's attendance on that month, the evening diary the child's diary, a fee credit the child's fees, a data request Privacy
- [x] A breach response process (the design's DPDP section): `docs/operations.md` section 7 (contain, find out, tell, recover, record), and the console's **Sign everyone out** for one school, which ends every sign-in there at once
- [x] One design system across the product (School Growth Lab): the tokens, Geist, the shared parts, the admin panel's flat menu with pill tabs, the walkthrough's dashboard, the console and the app — `docs/simple-panel.md` (Design system)
