# School ERP v2 — Progress & Change Tracker

What has been built, what changed, and what is still pending. Scope and checklists: [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress · ⬜ pending · ⏭️ deferred

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Monorepo foundation, infra & design system | ✅ | `pnpm dev` runs API, worker, admin, console and the mobile web app; typecheck, lint, tests and builds green |
| 2 | Multi-school data core (the three locks) | ⬜ | |
| 3 | Identity, roles & permissions ★ | ⬜ | |
| 4 | Platform console | ⬜ | |
| 5 | Academic structure & people | ⬜ | |
| 6 | Mobile app, notifications & notices | ⬜ | |
| 7 | Attendance & timetable | ⬜ | |
| 8 | Syllabus, pacing, teacher daily log & homework | ⬜ | |
| 9 | Exams, marks, report cards & exam paper engine | ⬜ | |
| 10 | Fees & fee recovery | ⬜ | |

## Change log

_Newest first. Each entry: date · module · what changed._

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
- Module 2: multi-school data core: `packages/db` (Prisma 7 schema, migrations, seed), FORCE RLS on every school table, `db.school(id, fn)`, composite foreign keys, `audit_log`, `platform_access_log`, files service, the cross-school test harness.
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
