# Parent and student apps API changelog

`/api/family/v1` · spec: [`v1.json`](./v1.json) · client: `createClient("family.v1", …)` from `packages/api-client`

Within a version, changes are additive only: new endpoints, new optional fields, and new enum values that apps must tolerate. A breaking change (a field removed, renamed or retyped, a meaning changed, an optional field made required) creates a new version of this surface only, with its own section here. The old version then gets a sunset date at least one full academic session later; until that date it answers with `Deprecation` and `Sunset` headers and the admin panel shows a banner.

Add an entry under **Unreleased** with every change to this surface, then move it under a dated heading when it ships.

## Unreleased

- Student login (doc "Login methods": "Student (optional, senior classes) · Admission number + password set by the parent"):
  - `GET`, `PUT` and `DELETE /students/{studentId}/login` (`getStudentLogin`, `setStudentPassword`, `turnOffStudentLogin`): a parent sees whether the child can have a login, sets or changes the password (a change signs the child out everywhere), or turns it off.
  - `GET /me/children` gains `kind`: `parent`, or `student` for a student's own login, which gets just that student. Show no switcher for a student.
  - A student's own token reads only: any call that sends or changes something answers `403 STUDENT_READ_ONLY`, and requests, notices, the privacy notice and the student-login calls answer `403 PARENTS_ONLY`. `GET /me/privacy` and `POST /me/privacy` now list 403.
  - A student's own login has no app lock: `/me/pin`, `/me/pin/lock` and `/me/fingerprint` answer `403 STUDENT_LOGIN`, and now list 403.

## v1

### 2026-12-10 · first published spec

Every call names the student, and the server checks the student is in the token's scope; one rule covers the sibling switch and the cross-school view.

- `GET /config` adds `privacyNotice` (whether the parent has acknowledged the current privacy notice) and `tour`.
- `GET /me/children`: the children this login may see, across schools, for the sibling switch.
- Privacy notice (DPDP): `GET` and `POST /me/privacy`.
- Attendance: `GET /students/{studentId}/attendance?month=`.
- Diary: `GET /students/{studentId}/diary?date=` and `POST /students/{studentId}/diary/seen`.
- Results: `GET /students/{studentId}/results` and the report card PDF, `GET /students/{studentId}/reportcards/{examId}`.
- Notices: `GET /students/{studentId}/announcements` (cursor pagination) and `POST /students/{studentId}/announcements/{announcementId}/read` (read, or acknowledge).
- Requests: `GET` and `POST /students/{studentId}/requests` (`Idempotency-Key`), `GET /students/{studentId}/requests/{requestId}`, and `POST …/comments` (`Idempotency-Key`).
- Past academic years: the attendance, diary, results, notices and requests calls take an optional `?session=` (a past year's id); answers name the year they cover.
- Notification inbox, app lock and first-launch tour: the same calls as the teacher app.
