# Teacher app API changelog

`/api/teacher/v1` · spec: [`v1.json`](./v1.json) · client: `createClient("teacher.v1", …)` from `packages/api-client`

Within a version, changes are additive only: new endpoints, new optional fields, and new enum values that apps must tolerate. A breaking change (a field removed, renamed or retyped, a meaning changed, an optional field made required) creates a new version of this surface only, with its own section here. The old version then gets a sunset date at least one full academic session later; until that date it answers with `Deprecation` and `Sunset` headers and the admin panel shows a banner.

Add an entry under **Unreleased** with every change to this surface, then move it under a dated heading when it ships.

## Unreleased

- Alerts on the phone (doc: "Delivered as a push notification and kept in an in-app list"):
  - `GET`, `PUT` and `DELETE /me/push` (`getPush`, `setPush`, `removePush`): whether this phone gets alerts, turn them on with the installed app's web-push subscription (`{ kind: "web", endpoint, keys }`) or a native app's FCM token (`{ kind: "fcm", token }`), or turn them off. One per phone; web push goes only to the browsers' own push services.
  - `POST /me/push/test` (`testPush`): a test alert to this phone, in the person's language (5 in 15 minutes).
  - `GET /config` answers `webPushKey`: the VAPID public key to subscribe with, or null when push isn't set up.
  - A tapped alert opens `/{app}/notifications/open/{id}`, which marks the notification read and opens the exact item; native apps can do the same with the inbox item's `link`.
- The app lock calls (`/me/pin`, `/me/pin/lock`, `/me/fingerprint`) now list 403. They are shared with the parent app, where a student's own login has no app lock; a teacher never gets it.

## v1

### 2026-12-10 · first published spec

- `GET /config` adds `tour` (whether the first-launch tour was seen) for this app.
- `GET /me/today`: today's periods in time order, whether it is a working day, and what still needs the teacher (registers, diary, marks to enter or check).
- Attendance: `GET` and `PUT /sections/{sectionId}/attendance/{date}`. `PUT` takes an `Idempotency-Key`; a correction to a past day needs a `reason`.
- Marks: `GET /assessments`, `GET /assessments/{assessmentId}`, `PUT /assessments/{assessmentId}/marks` and `POST /assessments/{assessmentId}/submit`, the last two with an `Idempotency-Key`.
- Parent requests: `GET /requests` (cursor pagination, `?view=open|closed`) and `POST /requests/{requestId}/decision` (`Idempotency-Key`).
- Notification inbox: `GET` and `POST /me/notifications`.
- App lock on this phone: `GET`, `PUT` and `DELETE /me/pin`, `POST /me/pin/lock`, and fingerprint unlock with `POST /me/fingerprint/options`, `PUT` and `DELETE /me/fingerprint`.
- First-launch tour: `GET` and `POST /me/tour`.
