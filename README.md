# VPS School ERP

Multi-tenant School ERP: one platform, many schools — a platform console, a school admin panel, a teacher app and a parent/student app (common + school-branded), all on one versioned API and one PostgreSQL schema with row-level security.

- **Plan & module checklists:** [`PLAN.md`](./PLAN.md)
- **What's done / pending / changed:** [`PROGRESS.md`](./PROGRESS.md)

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · PostgreSQL 16 · Drizzle ORM · Radix UI · Vitest

## Local setup

```bash
npm install
cp .env.example .env          # then set AUTH_SECRET and FILES_SECRET
npm run push:keys >> .env       # optional: alerts on phones (web push); without it pushes go to the log
                              # optional, for online fee payment: SECRETS_KEY (32+ random characters),
                              # and PAYMENTS_TEST_GATEWAY=on for the no-money test gateway the demo uses
npm run db:setup              # creates database vps_erp + roles vps_owner / vps_app
npm run db:migrate            # tables + row-level security
npm run db:seed               # demo schools, staff, students and families
npm run dev                   # http://localhost:3000
```

Run `npm run worker` in a second terminal to process events (absence alerts, digests) and scheduled jobs (fee reminders, online payment checks, school data exports, due deletions) outside requests.

Demo logins after `npm run db:seed`: the admin panel with school code `STANTHONY`, `principal@stanthony.edu.in` / `Demo@123`; the parent app with mobile `9200000001` (the OTP shows on screen in development). St. Anthony's has Fees switched on, with a year of receipts.

Running it in production (hosting, backups and restores, a school's data export and deletion, breach response): [`docs/RUNBOOK.md`](./docs/RUNBOOK.md).

### Useful scripts
| Script | What it does |
|---|---|
| `npm run db:generate` | Generate a migration from schema changes |
| `npm run db:reset` | Drop, recreate, migrate and seed |
| `npm test` | Tenant-isolation and service tests |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run ops:export -- CODE "reason"` | A full export of one school from the command line (see the runbook) |

## Project layout
```
src/app/            # surfaces: /platform, /admin, /teacher, /family, /api/{surface}/v1
src/components/     # design system (ui/) and shells
src/server/core/    # tenancy, identity, rbac, academics, people, events, audit, files, settings, notifications
src/server/modules/ # feature modules (attendance, diary, timetable, assessments, marks, fees, …)
scripts/            # db setup, migrate (+ RLS), seed, worker
tests/              # isolation and service tests
```
