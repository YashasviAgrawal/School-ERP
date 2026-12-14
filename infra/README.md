# infra

How the platform runs outside a developer's machine. The tech plan's shape:
stateless API copies behind Nginx, one PostgreSQL with row-level security,
one Redis, one file store.

| File | What it is |
|---|---|
| `docker-compose.yml` | The whole platform on one machine: Postgres 16, Redis 7, API, worker, admin panel, console, Nginx |
| `docker/Dockerfile` | One multi-stage build; `--target api`, `worker`, `admin` or `console` |
| `nginx/default.conf` | `/api/v2/*` → API on every host; `console.*` → console; any other host → the school admin panel |
| `nginx/proxy.conf` | Forwarded headers and the request id passed to the API |
| `postgres/init.sql` | The three database roles: `erp_owner` (migrations), `erp_app` (no BYPASSRLS), `erp_report` (read-only) |
| `.env.example` | Settings for compose (copy to `infra/.env`) |

## Run it all in Docker

```bash
docker compose -f infra/docker-compose.yml up --build
```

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

- TLS ends in front of Nginx (a load balancer, or certbot on the box). School admin panels are `<slug>.<ADMIN_BASE_DOMAIN>` (a wildcard certificate) or the school's own domain pointed here.
- The passwords in `postgres/init.sql` are for local use only. In production create the roles with your own passwords and give the API and worker `DATABASE_URL` for `erp_app`, never the owner.
- Scale by adding API containers behind Nginx; the API keeps no state (rate limits and queues live in Redis).
- The worker runs as its own container from the same code; run one, or more for heavy queues.
