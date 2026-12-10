# Parent and student apps API changelog

`/api/family/v1` · spec: [`v1.json`](./v1.json) · client: `createClient("family.v1", …)` from `packages/api-client`

Within a version, changes are additive only: new endpoints, new optional fields, and new enum values that apps must tolerate. A breaking change (a field removed, renamed or retyped, a meaning changed, an optional field made required) creates a new version of this surface only, with its own section here. The old version then gets a sunset date at least one full academic session later; until that date it answers with `Deprecation` and `Sunset` headers and the admin panel shows a banner.

Add an entry under **Unreleased** with every change to this surface, then move it under a dated heading when it ships.

## Unreleased

- Fees (doc Module 11, "Student/parent app: Dues, online payment, receipts"). Parents only: a student's own login gets `403 PARENTS_ONLY`.
  - `GET /students/{studentId}/fees` (`getFees`): the year's instalments with what each asks, what was paid, late fines and status; totals; `payNow`, the instalments to offer first; earlier years still owing (`arrears`); receipts; whether the parent can pay online. `dues` is null until the school publishes the class's fees. `?session=` shows a past year.
  - `GET /students/{studentId}/fees/receipts/{receiptId}` and `.../pdf` (`getFeeReceipt`, `getFeeReceiptPdf`): one receipt, as JSON or a PDF.
  - `POST /students/{studentId}/fees/orders` (`startFeePayment`): start paying whole instalments, oldest first, into the school's own Razorpay account; answers the key and order to open Razorpay's checkout with (or, on development servers, a test gateway page). Send an Idempotency-Key.
  - `POST /students/{studentId}/fees/orders/{orderId}/confirm` (`confirmFeePayment`) hands back Razorpay's payment id and signature; the receipt is made once. `GET /students/{studentId}/fees/orders/{orderId}` (`getFeePayment`) says how a payment stands.
  - Alerts of the new `fees` category: `fees.structure` (fees published), `fees.receipt` and `fees.receipt_cancelled`, and `fees.reminder` (before a due date, once overdue, or sent by the office). Each links to `/family/fees` or the receipt.
- Alerts on the phone (doc: "Delivered as a push notification and kept in an in-app list"):
  - `GET`, `PUT` and `DELETE /me/push` (`getPush`, `setPush`, `removePush`): whether this phone gets alerts, turn them on with the installed app's web-push subscription (`{ kind: "web", endpoint, keys }`) or a native app's FCM token (`{ kind: "fcm", token }`), or turn them off. One per phone; web push goes only to the browsers' own push services.
  - `POST /me/push/test` (`testPush`): a test alert to this phone, in the person's language (5 in 15 minutes). A student's own login gets no alerts: 403.
  - `GET /config` answers `webPushKey`: the VAPID public key to subscribe with, or null when push isn't set up.
  - A tapped alert opens `/{app}/notifications/open/{id}`, which marks the notification read and opens the exact item; native apps can do the same with the inbox item's `link`.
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
