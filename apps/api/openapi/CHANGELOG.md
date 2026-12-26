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

## 2026-12-26 · Fee figures on the dashboard (admin panel)

- **Added:** on `GET /dashboard`, `fees.days` (the last ten school days,
  oldest first: `{ date, amount }` received each day) and `fees.latest` (the
  five newest paid receipts, as the receipts list gives them).
- **Added:** nullable `recovery` on `GET /dashboard`, for those who see fee
  recovery: `{ month, monthDue, monthCollected, expected, collected,
  outstanding, defaulters }`, this month's dues and what has come in, the
  year so far, and what is still owed to date.

## 2026-12-25 · Features chosen by hand for a school (console)

- **Added:** optional `modules` (feature keys, at least one) on
  `POST /platform/schools`, and nullable `modules` on
  `PUT /platform/schools/{schoolId}/plan`: features picked by hand in place
  of the plan's. Left out, or `null` when changing the plan: the school
  follows its plan's features.
- **Added:** `customModules` (boolean) on the console's school views: true
  when the school's features were picked by hand.

## 2026-12-24 · Sign everyone out of a school (console)

- **Added:** `POST /platform/schools/{schoolId}/sign-out-everyone` (super
  admins; body `{ reason }`, 5 to 300 characters) answers
  `{ signedOutAt, sessions }`. Every sign-in at that school ends: an access
  token issued before `signedOutAt` gets 401 on its next request and the
  school's refresh tokens are revoked, so clients go back to sign-in as
  they do for any 401.
- **Added:** `signedOutAt` (nullable) on the console's school detail.

## 2026-12-24 · Which school a push is from

- **Apps:** every push's `data` carries `schoolId`, so a tap can open it in
  that school (the app switches there first). On the common app (a phone
  registered with no `brand`), a push's body starts with the school's name:
  "St. Anthony's Public School · Please send…". No route changed.

## 2026-12-24 · Notices to chosen students

- **Admin panel:** `GET /notices/students?q=` finds up to 20 students
  studying this year by name or admission number, for the school's senders
  (`notices.send_school`), so a role that sends notices needn't open student
  records.
- **Admin panel:** a notice's audience takes `studentIds` (up to 200): the
  chosen students' parents get it, and the students themselves with
  `students`, in place of classes and sections. Only the school's senders may
  choose students; another school's child, a leaver or an unknown id answers
  `404`. A notice gives the chosen students, with their class, as `students`
  (empty for every other notice).

## 2026-12-24 · Which school each app reaches

- **Console:** `PUT /platform/app-clients/{brand}` registers an app or changes
  its name and school (`schoolId`, or null for every school);
  `DELETE /platform/app-clients/{brand}` takes it off. The common app always
  reaches every school and can't be removed. `GET /platform/app-releases` gives
  each app's registration as `client` (null when it isn't registered).
- **Apps:** a school's own app reaches that school alone. Sign-in keeps only
  the person's places there and answers `403 NOT_IN_APP_SCHOOL` ("This number
  is not registered with {school}. Please contact the school office.") when
  there are none; an app that isn't registered gets `403 APP_NOT_REGISTERED`,
  and no code is sent. The memberships list, switching, renewal, Link a child
  and push registration keep to the school the sign-in's app reaches.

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
