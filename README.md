# School ERP (v2)

One TypeScript monorepo for a multi-school ERP: a NestJS + Prisma API, a Next.js school admin panel, a Next.js platform console, one Expo app for teachers, students and parents (common or school-branded), and a BullMQ worker, all on one PostgreSQL database with row-level security.

- **Plan & module checklists:** [`PLAN.md`](./PLAN.md)
- **What's done, changed and pending:** [`PROGRESS.md`](./PROGRESS.md)
- **Running it in Docker, production notes:** [`infra/README.md`](./infra/README.md)

## Layout

| Path | What |
|---|---|
| `apps/api` | NestJS API under `/api/v2` (port 4000) |
| `apps/worker` | BullMQ worker: same code as the API, its own process |
| `apps/admin` | School admin panel, Next.js (port 3000) |
| `apps/console` | Platform console, Next.js (port 3001) |
| `apps/mobile` | Expo app for parents, students, teachers and staff (web on port 8081); `brands/<slug>.json` per school app |
| `packages/db` | Prisma 7 schema, migrations (with row-level security), seed and `db.school(id, fn)` |
| `packages/contracts` | Zod schemas and types shared by the API and every app |
| `packages/api-client` | Typed fetch client with token refresh |
| `packages/ui` | Design tokens, `styles.css`, shared components and the app shell |
| `packages/config` | TypeScript, ESLint and Prettier settings |
| `infra/` | Docker Compose, Dockerfile, Nginx, database roles |

## Start developing

Needs Node 22.12+, pnpm 10 (`corepack enable`), PostgreSQL 16 and Redis 7.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
psql -U postgres -f infra/postgres/init.sql
```

Create the tables, switch on row-level security and add the demo plans and schools:

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

```bash
pnpm dev
```

That starts the API (http://localhost:4000/api/v2/health), the worker, the admin panel (http://localhost:3000), the console (http://localhost:3001) and the mobile app on the web (http://localhost:8081).

`pnpm db:reset` drops everything and runs the migrations and the seed again.

Checks, as CI runs them:

```bash
pnpm turbo run typecheck lint test build
```

Build the mobile app for a school's brand (for example VPS): `APP_BRAND=vps npx expo config` in `apps/mobile` shows the resolved config.

A new school's own app: give it an **App name** in the console, then **Details & brand → Mobile app → Download app kit**. In `apps/mobile`, `node scripts/add-brand.mjs <path>/<slug>.app-kit.json` writes `brands/<slug>.json` and the icon from the school's logo, and prints the rest (its EAS project once, then `node scripts/build-brands.mjs --only <slug>`).
