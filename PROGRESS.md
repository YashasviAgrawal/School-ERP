# VPS School ERP — Progress & Change Tracker

This file tracks **what has been built, what changed, and what is still pending**. The full scope and checklists live in [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress / partial · ⬜ pending · ⏭️ deferred (later phase)

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Project Foundation, Multi-tenant Core & Design System | ⬜ | |
| 2 | Identity, Login & App Scope | ⬜ | |
| 3 | Roles & Permissions (RBAC) ★ | ⬜ | |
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

### 2026-12-08 · Planning
- Read and analysed the 32-page *System Design & Flow Document*.
- Created `PLAN.md`: analysis, architecture, 10 modules with checklists, open-decision defaults, roadmap mapping.
- Created this tracker.

## Pending (next up)
- Module 1 — project scaffold, database, RLS, design system.

## Decisions log
| Date | Decision | Why |
|---|---|---|
| 2026-12-08 | Next.js 16 App Router + TypeScript + PostgreSQL 16 + Drizzle ORM | Requested stack is Next.js; Drizzle keeps SQL explicit, which suits row-level security |
| 2026-12-08 | Teacher & family apps built as mobile-first PWAs inside the same Next.js app | One codebase now; REST `/api/{surface}/v1` kept for future native apps |
| 2026-12-08 | Fees deferred to Module 11 | Struck out in the sketch (doc open decision) |
| 2026-12-08 | Per-permission scope `school` / `assigned` | Implements "class teacher vs subject teacher are the same role" from the doc |
