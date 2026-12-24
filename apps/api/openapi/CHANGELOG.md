# API v2 changelog

`v2.json` is the published spec of `/api/v2`, the one API the admin panel, the
console and the apps use. Within v2, changes are additive only: new routes, new
optional fields, new enum values that apps must tolerate. A breaking change (a
field removed, renamed or retyped, a meaning changed, an optional field made
required) makes a new version, and the old one stays live for at least one
academic session after its successor ships.

`apps/api/test/openapi.test.ts` builds the spec from the code and fails on a
breaking change, or when `v2.json` is out of date. To publish an additive
change, run `pnpm --filter @erp/api openapi` (it writes the spec only when
nothing breaks) and add an entry here, newest first, saying which side it is
for: **Admin panel**, **Console**, **Apps**, or **All**.

## 2026-12-24 · Client ids and retiring a version

- **All:** every client sends `X-Client-Id`: `app.<brand>.<platform>` for an
  app (`app.common.android`), `admin-web`, `console-web`. Apps send it with
  `X-App-Version` and `Accept-Language`, as the design asks; builds from
  before it send `x-app-brand` and `x-app-platform`, which are still read.
- **All:** while v2 is being retired, every answer carries `Deprecation`
  (RFC 9745) and `Sunset` (RFC 8594), readable from other origins; the admin
  panel shows a banner. v2 is current: nothing is sent yet.

## 2026-12-24 · First published spec

- **All:** 367 routes: who may call each (`security` and `x-access`: public,
  any signed-in member, a permission, or the console), what each takes (the
  same Zod schemas the forms use) and what each answers, with one error shape
  (`ApiError`) whose message follows `Accept-Language`.
- **Apps:** submits take an `Idempotency-Key`: a retry with the same key gets
  the first answer (`Idempotent-Replayed: true`), 409 while the first is
  still being saved, 422 when the key was used for a different request.
