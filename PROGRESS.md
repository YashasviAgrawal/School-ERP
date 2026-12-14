# School ERP v2 — Progress & Change Tracker

What has been built, what changed, and what is still pending. Scope and checklists: [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress · ⬜ pending · ⏭️ deferred

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Monorepo foundation, infra & design system | ✅ | `pnpm dev` runs API, worker, admin, console and the mobile web app; typecheck, lint, tests and builds green |
| 2 | Multi-school data core (the three locks) | ✅ | Prisma 7 schema and migrations, FORCE RLS on every school table, `db.school()`, audit and platform access logs, files service, route registry; 19 database and 19 API tests |
| 3 | Identity, roles & permissions ★ | 🟡 | Sign-in, roles, team access and audit APIs done and tested; admin and app screens next |
| 4 | Platform console | ⬜ | |
| 5 | Academic structure & people | ⬜ | |
| 6 | Mobile app, notifications & notices | ⬜ | |
| 7 | Attendance & timetable | ⬜ | |
| 8 | Syllabus, pacing, teacher daily log & homework | ⬜ | |
| 9 | Exams, marks, report cards & exam paper engine | ⬜ | |
| 10 | Fees & fee recovery | ⬜ | |

## Change log

_Newest first. Each entry: date · module · what changed._

### 2026-12-14 · Module 3 (part 2) — Roles, team access and the audit log (API)
- **Roles:** list (in the default order, with members), create (optionally copying another role), rename and recolour, set permissions, delete. Permissions outside the school's plan can't be given ("isn't part of your school's plan"); ones a role already holds outside the plan are kept, so they come back on an upgrade. "Own classes only" is accepted only for permissions where it means something. Student and Parent are fixed roles; default roles can't be deleted; a role in use can't be deleted.
- **Team access:** list staff with role, status, last seen and signed-in devices; give a person a staff role by email or phone (a new person can get a first password; **someone who already has an account is added as they are**, so a school can never set the password of a person from another school); change role; suspend (signs them out at once) and restore; sign a lost phone out.
- **Last-admin guard:** any change that would leave the school without an active person holding "Manage roles and team access" is refused, whether by editing the role, changing the person's role or suspending them.
- **Audit log:** newest first, cursor pages, filters by action, entity, person and dates; actor names; every change above is recorded with its before and after.
- **Lock 3:** list routes are probed with `expect: "no-leak"` (the answer must hold no School B id), others must answer 404 for School B's ids, including ids sent in the body (copying B's role, giving B's role to someone). The probe caught a real bug: Zod 4 treats a record keyed by an enum as needing every key, so a role with some permissions couldn't have been saved; fixed with `z.partialRecord`.
- **Checked:** 16 new tests (roles, plan limits including a route outside the plan, team access, the last-admin guard, audit paging); 72 API tests in all.

### 2026-12-14 · Module 3 (part 1) — Sign-in API and the permission guard
- **Tables:** `users` (one person across schools; email and phone unique), `memberships` (person, school, role), `roles`, `role_permissions` (with "all classes" or "own classes only"), `refresh_tokens`, `student_logins`, `otp_codes`, `platform_sessions`. School tables get row-level security from the same function as before. Two read-only policies let a person see **their own** memberships and those roles' names, and only while no school is set (`db.user()`), which the school picker needs; a schema test allows no other extra policy.
- **Permissions:** the catalogue lives in `packages/contracts` (39 permissions in 13 groups, each tied to a plan module or always on) with the seven default roles of the tech plan: School admin, Principal, Accountant, Front office, Teacher (own classes only), Student, Parent. `ensureDefaultRoles()` gives a school its roles; the seed now uses it.
- **Sign-in:** staff and teachers with email or mobile number and a password; parents and teachers with a 6-digit SMS code (DLT template id on every message, 5 minutes, one use, 5 tries; one code every 30 seconds and 5 an hour per number; the same answer for unknown numbers); students with the school code, admission number and password; console users with email, password and an authenticator code (RFC 6238, each code works once). Five wrong passwords lock that account's password sign-in for 15 minutes. Several schools or roles ⇒ a signed 10-minute choice token and a picker; a school hint (branded app, own admin address) narrows the choice.
- **Tokens:** 15-minute access JWT with the school in it; refresh tokens rotate on every use and are stored hashed; an old token coming back ends that device's whole sign-in, while a repeat within seconds (two tabs) gets "try again". Web: httpOnly cookie on `/api/v2/auth`, accepted only with the `X-ERP-Client` header. App: token in the body for SecureStore. Sign out, sign out everywhere, a list of signed-in devices with "sign out this device", and password change (which signs out the other devices).
- **Guard:** one global guard; every route declares `@Public()`, `@SignedIn()`, `@Permission("fees.waive")` or `@PlatformOnly()`, and a route without one is refused. The caller is loaded from the database on each request, so a suspended membership, a paused school or a downgraded plan applies at once; a permission outside the plan answers "isn't part of your school's plan".
- **Lock 3:** the route registry now has "self" routes (no id) and probed "school" routes; `cross-school.test.ts` signs in as School A's admin and sends School B's ids, which must answer 404; every non-public route must answer 401 without a token.
- **Checked:** 21 sign-in tests, 4 cross-school and registry tests, 11 new database tests (default roles, the sign-in policies, password hashing, sealed secrets, the report role can't read hashes); 45 API and 30 database tests in all.

### 2026-12-14 · Module 2 — Multi-school data core (the three locks)
- **`packages/db`:** Prisma 7 (`prisma-client` generator, CommonJS output, `pg` driver adapter). Global tables `plans`, `plan_modules`, `schools` (code, slug, own domain, status, plan, brand), `platform_users` (role, TOTP secret). School tables `audit_log`, `platform_access_log` and `files`; every one has `school_id` first, `UNIQUE (school_id, id)` and indexes that start with `school_id`. Ids are UUID v7.
- **Lock 2, row-level security:** the migration adds `erp_current_school()` and `erp_secure_school_tables()`, which finds every table with a `school_id` column and turns on `FORCE ROW LEVEL SECURITY` with one `school_isolation` policy (read and write), a read-only policy for `erp_report`, and the grants. `pnpm db:migrate` runs the migrations and then this function, so a new table is covered as soon as it exists. `erp_app` can't change or delete audit rows, can't read the migrations table, and can't turn RLS off; `erp_report` reads every school but can't write or read platform users.
- **School context:** `db.school(id, fn)` opens a transaction and sets `app.school_id` (and the user id) for that transaction only, so a pooled connection never carries one school into the next request. A missing or malformed id is refused before any query. `db.platform(fn)` is for the global tables.
- **Composite foreign keys:** a row that points at another row of a school table does so through `(school_id, id)`, so it can't point into another school even by mistake (`files.replaces_id` is the first one; a schema test fails if a future one leaves `school_id` out).
- **Audit:** `audit(tx, schoolId, entry)` and `changes(before, after)` keep only what changed and hide passwords, secrets, tokens, OTPs and PINs.
- **Platform visits:** `logPlatformVisit()` writes who opened a school from the console, why (a reason is required) and what they did, into that school's own `platform_access_log`, so the school can see it.
- **Files:** keys are `schools/<school_id>/<purpose>/<uuid>.<ext>`; each purpose (logo, photos, attachments, report cards, exam papers, imports, exports) has its own allowed types and size limit. Uploads and downloads go through short-lived signed links after a school check. Two drivers behind one interface: **local disk** (HMAC-signed links served by the API, written to a temporary file then moved into place, path checks) and **S3** (presigned PUT with type and size signed in, presigned GET).
- **Jobs and Redis:** `schoolProcessor()` runs a job inside `db.school(job.schoolId)` and refuses a job without one; Redis keys for a school go through `schoolKey()`.
- **Lock 3, the route registry:** `apps/api/test/isolation/routes.ts` lists every route with its kind (public, signed link, school, platform). The suite reads the live router and fails on any route that isn't listed, so a new endpoint can't ship without a cross-school check.
- **Infra and CI:** a `migrate` image target and Compose service that runs before the API and worker; a `files` volume; `FILES_SIGNING_KEY` must be set in production (Compose stops with a message if it isn't). CI now migrates and seeds before the tests. `erp_owner` gets `CREATEDB` for Prisma's shadow database.
- **Seed:** three plans (Starter, Standard, Premium, with their modules) and two schools, St. Anthony's Public School (Premium, CBSE) and Green Valley School (Standard, on trial). Safe to run again.
- **Checked:** 19 database tests (no school context ⇒ no rows; School A can't read, change, delete, insert into or move rows to School B; the composite key refuses B's file; no leak through the pool; audit rows insert-only; RLS can't be switched off; the report role; schema rules on every school table and role) and 19 API tests (route registry, local upload and download round trip, other school's file ⇒ not found, forged, expired, wrong-type and too-big links, S3 presigning, school jobs, platform visit logging). Full `turbo run typecheck lint test build` green (31 tasks); the API runs from a production `pnpm deploy` bundle with `@erp/db`; `pnpm dev` from scratch brings up all four apps and the admin status card shows the database connected through Prisma.

### 2026-12-14 · Module 1 — Monorepo foundation, infra & design system
- **Workspace:** pnpm workspaces (hoisted, so Metro and Next share one React) + Turborepo with `build`, `dev`, `typecheck`, `lint`, `test`. `pnpm dev` builds the shared packages first, then starts everything. `packages/config` holds the TypeScript bases (library, Nest, Next, React Native), ESLint flat configs and Prettier.
- **API (`apps/api`):** NestJS under `/api/v2`; settings checked with Zod at start (reads the repo `.env` only on a developer machine); JSON logs (pino) with a request id that is echoed back and carries the school and role once sign-in exists; one error shape `{ error: { code, message, details?, requestId } }` for every failure; helmet, CORS with credentials, `trust proxy` for the Nginx hop; rate limiting (300/min per client) with the counters in **Redis** so every API copy shares them; `GET /api/v2/health` checks Postgres, Redis and the worker's heartbeat.
- **Worker (`apps/worker`):** BullMQ on the same code as the API: five queues (`platform`, `notify`, `pdf`, `reminders`, `bulk`); a school queue refuses a job without `schoolId`; a heartbeat every minute; graceful shutdown.
- **Design system (`packages/ui`):** the first build's tokens (oklch, indigo brand, status colours, soft shadows, light and dark) and components (button, input, select, dialog, sheet, dropdown, table, card, badge, tabs, tooltip, popover, toast, skeleton, empty state, stat card, page header), Inter font. New: the **app shell** (sidebar with groups, sticky top bar with breadcrumbs, Ctrl/⌘ K page search, phone menu, appearance switch: light, dark or follow the device), a live **system status card**, and `tokens.ts` with the same colours as hex for the mobile app.
- **Admin panel (`apps/admin`, :3000) and console (`apps/console`, :3001):** Next.js 16 with Tailwind 4 and the shared shell. The dashboard shows live system status and every feature still to come; each upcoming page says what it will do and which module builds it. `/api/v2` is proxied to the API so cookies stay first-party.
- **Mobile (`apps/mobile`, web :8081):** Expo 58 + expo-router; one app with a welcome screen that asks who you are (parent, teacher, student, staff) and a sign-in screen per role that states how that person signs in; theme from the shared tokens with the brand colour swapped in; a server status line. **Brands:** `brands/common.json` and `brands/vps.json`; `app.config.ts` reads `APP_BRAND`, checks the brand file and sets the app name, ids, scheme, colours and the update channel.
- **Contracts and client:** `packages/contracts` (error shape, health, ids, dates, pages); `packages/api-client` (prefixes `/api/v2`, bearer token for mobile, one shared refresh on 401 then a retry, sign-out when the refresh fails, errors as `ApiError`, plain-words network failure, optional runtime schema check).
- **Infra:** `infra/docker/Dockerfile` (targets `api`, `worker`, `admin`, `console`; `pnpm deploy` bundles; Next standalone), `infra/docker-compose.yml` (Postgres 16, Redis 7, API, worker, admin, console, Nginx), Nginx routing `/api/v2` to the API on every host and `console.*` to the console, `infra/postgres/init.sql` with the three roles (`erp_owner`, `erp_app` without BYPASSRLS, `erp_report`), `.env.example` files.
- **CI:** `.github/workflows/ci.yml`: install, database roles, typecheck + lint, tests (Postgres and Redis services), build, every brand's Expo config; a second job builds the four Docker images and checks the Nginx and Compose files.
- **Checked:** 4 tests in the API (health with DB, Redis and worker; error shape; security headers; Redis rate-limit storage), 6 in the API client, 4 in mobile (brands), 3 in the UI (navigation, breadcrumbs, filtering); typecheck and lint clean everywhere; production builds; the API and worker run from `pnpm deploy` bundles and the admin panel from its standalone server; in a browser: admin and console at 1440 px in light and dark (search, breadcrumbs, upcoming pages), the admin phone menu, and the mobile web app on an iPhone 13 viewport in light and dark (welcome → teacher sign-in → back, server status green).

### 2026-12-14 · Planning
- Read the *School ERP tech plan* (12 pages) and turned it into `PLAN.md`: the stack and repo layout, the three locks for multi-school data, logins and roles, white-label apps, notifications, files, backups, deploy, and the eight build phases mapped onto 10 modules.
- Started this rebuild on its own branch, `claude/erp-v2-monorepo`, from `main`. The first build (single Next.js app with Drizzle) stays on `claude/vigilant-cerf-9dkx5x`; its working domain logic is ported here module by module.

## Pending (next up)
- Module 3, rest: the admin panel's sign-in, school picker, roles editor, team access and audit log screens, and the app's sign-in for each role.
- The signed-in file endpoints (ask for an upload link, confirm, download link) arrive with the first screen that uploads (school logo, Module 4).
- Module 4: the console guard that calls `logPlatformVisit()` on every visit into a school.
- S3 is tested by checking the presigned links; a real bucket or MinIO has not been exercised here.
- Docker images are built in CI only: this environment has no Docker daemon. Their bundles were checked by running the same `pnpm deploy` output and the Next standalone server directly.

## Decisions log
| Date | Decision | Why |
|---|---|---|
| 2026-12-14 | Rebuild on a new branch from `main`, as a pnpm + Turborepo monorepo | The tech plan's layout (`apps/api`, `apps/admin`, `apps/console`, `apps/mobile`, `apps/worker`, `packages/*`, `infra/`) can't be reached by reshaping the first build in place |
| 2026-12-14 | Keep NestJS; Prisma 7 with the `pg` driver adapter | The plan recommends NestJS for guards and modules; Prisma 7's driver adapter runs the `set_config` school context on the same connection as the queries |
| 2026-12-14 | The API lives under `/api/v2` | The plan's move from the live system routes `/api/v2/*` to NestJS and everything else to the old backend |
| 2026-12-14 | Rate-limit counters in Redis, not in memory | The API must stay stateless so more copies can be added behind Nginx |
| 2026-12-14 | Web apps call `/api/v2` on their own origin (proxied), mobile calls the API directly | The web's httpOnly refresh cookie stays first-party; the app keeps its token in SecureStore |
| 2026-12-14 | Shared UI shipped as TypeScript source (`transpilePackages`), contracts and client compiled to CommonJS | The NestJS API needs compiled packages; the design system needs Tailwind to see its class names |
| 2026-12-14 | Upcoming features appear in the navigation with a page that says what they will do and which module builds them | People see the whole product from day one, and nothing pretends to work before it does |
| 2026-12-14 | Outside services behind adapters with local stand-ins (files on disk with signed URLs, console SMS/WhatsApp/push, test payment gateway) | Everything can be run and tested here; production switches by environment variable |
| 2026-12-14 | RLS is applied by a database function that migrations and `db:migrate` call, not written table by table | A new school table can't be forgotten; a schema test fails if one slips through |
| 2026-12-14 | Audit and platform access rows are insert-only for the app role | A log that the app can rewrite proves nothing |
| 2026-12-14 | Console visits are logged in the visited school's own table | The school can see who from the platform looked at its data, and why |
| 2026-12-14 | Prisma 7 client generated as CommonJS with `.js` import paths | The NestJS API and the worker load it as compiled JavaScript without a bundler |
| 2026-12-14 | Tokens signed in-house (HS256 with `node:crypto`), passwords with scrypt, authenticator codes per RFC 6238 | No native modules in the Docker images; each piece is small and covered by tests |
| 2026-12-14 | The caller's role and permissions are read from the database on every request, not trusted from the token | Removing someone, changing a role or downgrading a plan works at once, not after 15 minutes |
| 2026-12-14 | Refresh tokens carry their school (`<school>.<id>.<secret>`) and live in a school table | Refreshing runs inside that school's row-level security like everything else |
| 2026-12-14 | Sign-in before a school is chosen uses two narrow read-only policies (own memberships, their roles), active only when no school is set | The picker needs a person's schools; a school transaction still sees only its own school |
