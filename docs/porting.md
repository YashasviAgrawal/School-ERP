# Moving the live VPS ERP across

The tech plan's "Moving the live VPS ERP across", made concrete for this repository. VPS
keeps working the whole time: the new API takes over one module at a time, and an old
Django or Next.js route is switched off only after its replacement has run in
production.

**Today**: VPS runs Django (REST API), a Next.js admin panel at `admin.thevpss.com`, and
its own Postgres. **The platform**: this repository on the production server
([operations.md](operations.md)), with its own database schema (Prisma), already
multi-school with row-level security.

The tech plan assumed the new code would grow inside VPS's database. The platform was
built first with its own schema, so two things change: VPS's tables move into the
platform's database under their own Postgres schema, and each module's rows are copied
into the platform's tables when that module moves. Everything else follows the plan.

## 1. Make VPS the first tenant

1. In the console, create the school: name, code `VPS`, address `vps` (so
   `vps.yourerp.in` works at once), and its plan. Note its id: every VPS row in the
   platform carries it as `school_id`.
2. Give the plan only the modules that have moved (none at first). The admin panel and
   the app show a school only its plan's modules, so a module appears for VPS when its
   data has moved.

Row-level security is already on for every school table in the platform; the copies in
step 5 run as VPS's school, so they can't write into another school.

## 2. One database, one schema owner

Bring VPS's database into the platform's database as a separate Postgres schema,
`legacy`, so both backends read the same database during the move and Prisma's
migrations never touch Django's tables (they only manage `public`).

```bash
# on a machine that reaches both databases
pg_dump --format=custom --no-owner --no-privileges -d "$VPS_DATABASE_URL" -f vps.dump
createdb -d "$SCRATCH_ADMIN_URL" vps_rename
pg_restore --no-owner -d "$SCRATCH_URL/vps_rename" vps.dump
psql "$SCRATCH_URL/vps_rename" -c 'ALTER SCHEMA public RENAME TO legacy'
pg_dump --format=custom --no-owner --schema=legacy -d "$SCRATCH_URL/vps_rename" -f legacy.dump
pg_restore --no-owner --role=erp_owner -d "$PLATFORM_OWNER_URL" legacy.dump
```

Then, as `erp_owner`:

```sql
CREATE ROLE vps_legacy LOGIN PASSWORD '<password>' NOBYPASSRLS;
GRANT USAGE ON SCHEMA legacy TO vps_legacy;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA legacy TO vps_legacy;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA legacy TO vps_legacy;
```

Point Django at it, with `legacy` as its search path, and stop Django changing the
schema: set `managed = False` on every model (the tech plan's "only Prisma migrations
change the database") and stop running `manage.py migrate`.

```python
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": "<rds endpoint>", "NAME": "erp", "USER": "vps_legacy", "PASSWORD": "...",
        "OPTIONS": {"options": "-c search_path=legacy", "sslmode": "require"},
    }
}
```

Do this at a quiet time with Django stopped (the dump is the cut-over), then start
Django on the new database. The `legacy` schema is in the nightly backup like everything
else, and it is dropped at the end.

## 3. One sign-in for both backends

Teachers and staff sign in on the platform. Django accepts the same token, so whichever
backend answers, nobody signs in twice.

The platform's access tokens are HS256 JSON Web Tokens signed with `JWT_SECRET`, valid
for 15 minutes, with these claims: `typ` `"access"`, `aud` `"school"`, `sub` (the user's
id), `sid` (the school's id), `mid` (the membership), `fid` (the sign-in), `iat`, `exp`.
Add this to Django, with `ERP_JWT_SECRET` (the production `JWT_SECRET`) and
`ERP_SCHOOL_ID` (VPS's id) in its settings:

```python
# erp_v2_auth.py
import base64, hashlib, hmac, json, time

from django.conf import settings
from rest_framework import authentication, exceptions


def _b64(part):
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def verify_v2_token(token, secret, school_id, now=None):
    """The claims of a valid platform access token for this school, else None."""
    try:
        h, b, s = token.split(".")
        header, claims = json.loads(_b64(h)), json.loads(_b64(b))
    except (ValueError, TypeError):
        return None
    if not isinstance(header, dict) or not isinstance(claims, dict) or header.get("alg") != "HS256":
        return None
    want = base64.urlsafe_b64encode(hmac.new(secret.encode(), f"{h}.{b}".encode(), hashlib.sha256).digest()).rstrip(b"=")
    if not hmac.compare_digest(want, s.encode()):
        return None
    if not isinstance(claims.get("exp"), (int, float)) or claims["exp"] <= (now or time.time()):
        return None
    if claims.get("aud") != "school" or claims.get("typ") != "access" or not isinstance(claims.get("sub"), str):
        return None
    if claims.get("sid") != school_id:
        return None
    return claims


class PlatformTokenAuthentication(authentication.BaseAuthentication):
    """Authorization: Bearer <platform access token> -> the Django user mapped to that platform user."""

    def authenticate(self, request):
        auth = request.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return None
        claims = verify_v2_token(auth[7:], settings.ERP_JWT_SECRET, settings.ERP_SCHOOL_ID)
        if claims is None:
            raise exceptions.AuthenticationFailed("Sign in again.")
        from .models import PlatformUserLink  # legacy_user_id <-> platform user id, filled in step 5

        link = PlatformUserLink.objects.select_related("user").filter(platform_user_id=claims["sub"]).first()
        if link is None or not link.user.is_active:
            raise exceptions.AuthenticationFailed("This account isn't set up for the old screens.")
        return (link.user, claims)
```

Put it first in `REST_FRAMEWORK["DEFAULT_AUTHENTICATION_CLASSES"]`. The token check
was tested against tokens from this API: a valid one passes; a wrong secret, another
school, an expired token, edited claims, `alg: none` and malformed input are refused.

Old pages get a token the same way the platform's admin panel does: on
`admin.thevpss.com`, `POST /api/v2/auth/refresh` with the header `X-ERP-Client: web`
(the platform's sign-in cookie is first-party there, step 4) answers
`{ tokens: { accessToken, expiresAt }, me }`. Send `accessToken` to Django as
`Authorization: Bearer` and refresh it before `expiresAt`.

## 4. Route by path

Point `admin.thevpss.com` at the platform's server, and set it as VPS's custom domain in
the console so it gets a certificate (operations.md, section 3). Until the old admin
panel is retired, the edge sends `/api/v2/*` to the platform and everything else to the
old VPS server. Add this to `infra/deploy/edge/default.conf.template` for the move, above
the other `server` blocks:

```nginx
# during the move: VPS's own domain, old server for everything but /api/v2
server {
  listen 443 ssl;
  http2 on;
  server_name admin.thevpss.com;
  add_header Strict-Transport-Security "max-age=31536000" always;

  location ^~ /api/v2/internal/ { return 404; }
  location /api/v2/ {
    proxy_pass http://production-api:4000;
    include /etc/nginx/snippets/proxy.conf;
  }
  location / {
    proxy_pass https://old.thevpss.com;     # the old server's own address
    proxy_ssl_server_name on;
    proxy_set_header Host old.thevpss.com;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
  }
}
```

Ship it with `deploy.sh edge` (or a push to main). When a module moves, its old routes
stop being called. Watch for a week (Sentry filtered by VPS's `school_id`, and the old
server's access log for that module's paths), then delete the old code.

## 5. Move a module at a time

In the tech plan's order:

1. Schools, users and roles
2. Students, classes and staff
3. Attendance and timetable
4. Syllabus and pacing
5. Fees
6. The teacher log and exams

For each module:

1. **Map** each old table and column to the platform's (`packages/db/prisma/schema.prisma`).
   Keep a map of old ids to new ones in `legacy.id_map (entity, legacy_id, new_id)`, so
   later modules can find the students, classes and staff the earlier ones made.
2. **Rehearse on staging**: restore the latest production backup into staging (the drill
   in operations.md, with `--keep`), run the copy there, and compare counts and a few
   records by hand with the old screens.
3. **Copy**, in one transaction, as `erp_owner` with VPS's school set, so row-level
   security applies (a sketch for students):

   ```sql
   BEGIN;
   SELECT set_config('app.school_id', '<vps school id>', true);
   INSERT INTO legacy.id_map (entity, legacy_id, new_id)
     SELECT 'student', s.id::text, gen_random_uuid() FROM legacy.students_student s
     ON CONFLICT DO NOTHING;
   INSERT INTO public.students (id, school_id, admission_no, name, gender, date_of_birth,
                                admission_date, address, status, created_at, updated_at)
     SELECT m.new_id, '<vps school id>', s.admission_number, s.full_name, ...
     FROM legacy.students_student s
     JOIN legacy.id_map m ON m.entity = 'student' AND m.legacy_id = s.id::text;
   COMMIT;
   ```

   `app.school_id` is the setting the platform's row-level security reads
   (`packages/db/src/client.ts`). Copy only what the platform has a place for; keep the
   rest in `legacy` until it's dropped.

4. **Switch**: freeze writes to that module on the old screens for the copy (minutes),
   copy, add the module to VPS's plan in the console, and point the old pages' calls for
   that module at `/api/v2` through `packages/api-client` (the pages themselves stay
   until step 6 below).
5. **Watch a week**, then delete the old views, routes and tables for that module (the
   tables in a Prisma migration: `DROP TABLE legacy.<table>`).

The tech plan's test for "done" on the core modules: VPS runs a full week with no Django
calls for students, classes, staff, attendance, timetable, syllabus and pacing. The
cross-school tests in `apps/api/test/isolation` already cover every platform route, so a
ported route that misses a check fails CI.

## 6. The admin panel

The old admin pages stay during the move and call the platform through
`packages/api-client` for each moved module. When the last module has moved, switch
`admin.thevpss.com` to the platform's admin panel: remove the block from step 4, and the
domain then reaches the admin panel like any school's own domain. Delete the old admin
panel after a week.

## 7. The app

The VPS app is this repository's app built with `APP_BRAND=vps`
(`apps/mobile/brands/vps.json`, update channel `vps`). It shows only the modules in
VPS's plan, so adding a module to the plan shows it in the app. Register it once in the
console before the first v2 build goes out, or it signs no one in: **Apps** >
**Register an app**, App id `vps`, its App name, and VPS as the school it reaches. It
then reaches VPS alone, as the old app did. Changes to the app's
code reach phones as an over-the-air update to the `vps` channel, with no store release:

```bash
cd apps/mobile && APP_BRAND=vps npx eas update --channel vps --message "Attendance on v2"
```

A store release is needed only when the app's native parts change (a new Expo module,
or a new app version).

## When it's done

- No calls reach Django or the old Next.js routes for a week.
- Drop the `legacy` schema and the `vps_legacy` role, remove the old server from the
  edge, and shut the old server down after a final backup of it is safely stored.

Use an AI coding assistant to port each Django view or Next.js route with its tests: the
logic is mostly CRUD, and the cross-school tests catch any route that misses a check.
