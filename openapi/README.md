# VPS School ERP REST API

One OpenAPI 3.1 file per surface version, generated from the zod contracts in `src/server/api/contract` (the same schemas the routes validate with). Each surface keeps a changelog beside its spec.

| Surface | Base path | Used by | Spec | Changelog |
| --- | --- | --- | --- | --- |
| auth | `/api/auth/v1` | every app: OTP, password sign-in, token refresh, app lock | [v1](./auth/v1.json) | [CHANGELOG](./auth/CHANGELOG.md) |
| platform | `/api/platform/v1` | the platform console | [v1](./platform/v1.json) | [CHANGELOG](./platform/CHANGELOG.md) |
| admin | `/api/admin/v1` | integrations for one school | [v1](./admin/v1.json) | [CHANGELOG](./admin/CHANGELOG.md) |
| teacher | `/api/teacher/v1` | the teacher app | [v1](./teacher/v1.json) | [CHANGELOG](./teacher/CHANGELOG.md) |
| family | `/api/family/v1` | the parent and student apps, common and branded | [v1](./family/v1.json) | [CHANGELOG](./family/CHANGELOG.md) |

## Conventions

- JSON with camelCase fields. IDs are UUIDs. Dates are ISO 8601; times are in the school's time zone.
- Lists page with `cursor` and `limit`; the answer's `nextCursor` is null on the last page.
- One error shape: `{ "error": { "code": "VALIDATION_FAILED", "message": "…", "details": { … } } }`.
- Submit actions (attendance, marks, requests) take an `Idempotency-Key` header; a retry with the same key gets the first answer back.
- Apps send `X-Client-Id`, `X-App-Version` and `Accept-Language` (en or hi) on every call. Every answer carries `X-API-Version`.

## Changing the API

1. Change the contract in `src/server/api/contract/<surface>.ts` and the route together.
2. Run `npm run api:spec`. It rewrites the specs and `packages/api-client`, and refuses a change that breaks the published spec.
3. Add a line under **Unreleased** in the surface's `CHANGELOG.md`.
4. Commit the regenerated files with the change.

Within a version, changes are additive only: new endpoints, new optional fields, new enum values apps must tolerate. A breaking change goes in a new version of that surface only:

1. Add `contract/<surface>.v2.ts` and its routes under `src/app/api/<surface>/v2`, plus a `SURFACE_VERSIONS` entry.
2. In `src/server/api/versions.ts`, mark the old version `deprecated`, with a `sunset` at least one full academic session after v2 ships and `successor: "v2"`.
3. From then on the old version answers with `Deprecation`, `Sunset` and a `Link` to its successor, and the admin panel shows a banner. The apps' minimum version in `/config` is raised only after the sunset date.

## Checks

- `npm run api:check` (CI): the committed specs and client match the contracts, and nothing breaks the specs on the base branch (`API_BASE_REF`, default `origin/main`).
- `tests/api-contract.test.ts`: every route is in a spec and every operation has a route; the breaking-change rules; deprecation headers; the typed client.
- Every REST call the other test files make is checked against these files (`tests/helpers/contract.ts`). A 2xx body must match the operation's 200 schema exactly, with no field the spec doesn't list. Any other status must be one the operation documents, in the error shape.
