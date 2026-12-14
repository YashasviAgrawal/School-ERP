# School ERP v2 — Progress & Change Tracker

What has been built, what changed, and what is still pending. Scope and checklists: [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress · ⬜ pending · ⏭️ deferred

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Monorepo foundation, infra & design system | ⬜ | |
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

### 2026-12-14 · Planning
- Read the *School ERP tech plan* (12 pages) and turned it into `PLAN.md`: the stack and repo layout, the three locks for multi-school data, logins and roles, white-label apps, notifications, files, backups, deploy, and the eight build phases mapped onto 10 modules.
- Started this rebuild on its own branch, `claude/erp-v2-monorepo`, from `main`. The first build (single Next.js app with Drizzle) stays on `claude/vigilant-cerf-9dkx5x`; its working domain logic is ported here module by module.

## Pending (next up)
- Module 1: monorepo foundation.

## Decisions log
| Date | Decision | Why |
|---|---|---|
| 2026-12-14 | Rebuild on a new branch from `main`, as a pnpm + Turborepo monorepo | The tech plan's layout (`apps/api`, `apps/admin`, `apps/console`, `apps/mobile`, `apps/worker`, `packages/*`, `infra/`) can't be reached by reshaping the first build in place |
| 2026-12-14 | Keep NestJS; Prisma 7 with the `pg` driver adapter | The plan recommends NestJS for guards and modules; Prisma 7's driver adapter runs the `set_config` school context on the same connection as the queries |
| 2026-12-14 | The API lives under `/api/v2` | The plan's move from the live system routes `/api/v2/*` to NestJS and everything else to the old backend |
| 2026-12-14 | Outside services behind adapters with local stand-ins (files on disk with signed URLs, console SMS/WhatsApp/push, test payment gateway) | Everything can be run and tested here; production switches by environment variable |
