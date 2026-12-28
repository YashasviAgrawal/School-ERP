# infra

How the platform runs outside a developer's machine. The tech plan's shape:
stateless API copies behind Nginx, one PostgreSQL with row-level security,
one Redis, one file store.

| File | What it is |
|---|---|
| `docker-compose.yml` | The whole platform on one machine: Postgres 16, Redis 7, migrations, API, worker, admin panel, console, Nginx |
| `docker/Dockerfile` | One multi-stage build; `--target api`, `worker`, `admin`, `console` or `migrate` |
| `nginx/default.conf` | `/api/v2/*` → API on every host; `console.*` → console; any other host → the school admin panel |
| `nginx/proxy.conf` | Forwarded headers and the request id passed to the API |
| `postgres/init.sql` | The database roles: `erp_owner` (migrations), `erp_app` (no BYPASSRLS), `erp_report` (read-only), `erp_backup` (reads everything for the nightly dump, writes nothing) |
| `.env.example` | Settings for compose (copy to `infra/.env`) |
| `backup/` | The nightly `pg_dump` to a second-region bucket (`backup.sh`) and the restore drill (`restore-check.sh`), run by the `backup` image's schedule |
| `deploy/` | Production on one server: `stack.yml` (production or staging from ECR images), `edge.yml` and `edge/` (Nginx with Let's Encrypt), `deploy.sh` (run on the server), `ship.sh` and `changed.sh` (run by `.github/workflows/deploy.yml`), `alarms.sh` (CloudWatch alarms), settings examples |
| `render/` and `/render.yaml` | A free test copy on Render with demo data ([steps](render/README.md)); never for real students |

The production setup, deploys, backups and monitoring are in [docs/operations.md](../docs/operations.md); moving the live VPS ERP across is in [docs/porting.md](../docs/porting.md).

## Run it all in Docker

Copy the settings and set `FILES_SIGNING_KEY`, `JWT_SECRET` and `SECRETS_KEY` (compose refuses to start without them; each one from `openssl rand -hex 32`):

```bash
cp infra/.env.example infra/.env
```

```bash
openssl rand -hex 32
```

```bash
docker compose -f infra/docker-compose.yml up --build
```

The `migrate` service runs the migrations and switches on row-level security as the owner role, then exits; the API and worker start after it succeeds.

- School admin panel: http://localhost:8080
- Platform console: http://console.localhost:8080
- API health: http://localhost:8080/api/v2/health

## Only the databases (for `pnpm dev`)

```bash
docker compose -f infra/docker-compose.yml up postgres redis
```

Without Docker, run Postgres 16 and Redis 7 yourself and create the roles once:

```bash
psql -U postgres -f infra/postgres/init.sql
```

## Production notes

- This compose file is for trying the platform on one machine. Production uses `deploy/` instead: TLS ends at the edge Nginx with a wildcard certificate for `<slug>.yourerp.in` and one per school domain, issued automatically (see docs/operations.md).
- The passwords in `postgres/init.sql` are for local use only. In production create the roles with your own passwords and give the API and worker `DATABASE_URL` for `erp_app`, never the owner.
- Scale by adding API containers behind Nginx; the API keeps no state (rate limits and queues live in Redis).
- Run migrations only as `erp_owner` (`DATABASE_OWNER_URL`). They end by calling `erp_secure_school_tables()`, which puts `FORCE ROW LEVEL SECURITY` and the school policy on every table with a `school_id` column.
- Files: `STORAGE_DRIVER=local` keeps them in the `files` volume behind signed links; `STORAGE_DRIVER=s3` with `S3_BUCKET` and `S3_REGION` (and `S3_ENDPOINT` for MinIO or R2) uses presigned links instead.
- The worker runs as its own container from the same code; run one, or more for heavy queues.
- Error reports go to Sentry when a DSN is set (empty: off). `SENTRY_DSN` is read by the API and worker when they start; `WEB_SENTRY_DSN` is baked into the admin panel and console when their images are built (`NEXT_PUBLIC_SENTRY_DSN`); the app's EAS build takes `EXPO_PUBLIC_SENTRY_DSN`, and with `SENTRY_ORG`, `SENTRY_PROJECT` and the `SENTRY_AUTH_TOKEN` secret it uploads its source maps. Every report is tagged with `service`, `school_id`, `role` and (from the API) `request_id` and the route, which match the JSON logs; reports never carry a user, cookies, headers, bodies or query strings. Set `APP_VERSION` to the image tag so a report names the release.
