# VPS School ERP — Operations runbook

How the VPS team runs the service: hosting, backups and restores, a school's data export
and deletion, and what to do after a data breach. It covers the design document's
Security and Privacy rules: "Daily encrypted backups with point-in-time restore; a full
export of one school on request", "Host in an Indian cloud region", and from the DPDP
section, "a breach response process, and export or deletion of a school's data on request".

> This is not legal advice. Have a lawyer check the breach timelines and the data processing
> agreement before launch, and again when the DPDP Rules' obligations start (around May 2027).

---

## 1. What runs where

| Part | What it is | Notes |
|---|---|---|
| Web | `npm run build && npm start` (Next.js) | Admin panel, teacher and parent apps, REST API. Stateless; run two or more behind the load balancer. |
| Worker | `npm run worker` | Drains the event outbox and runs scheduled jobs: alerts, diary digest, request reminders, scheduled notices, fee reminders (every 30 minutes, sent 9 am to 8 pm school time), **online payment checks** (every 5 minutes), **school data exports** (every minute) and **due deletions** (every 15 minutes). Run exactly one per environment; two are safe (jobs claim their work) but wasteful. |
| Database | PostgreSQL 16 | Row-level security on every school table (`scripts/rls.sql`, applied by `npm run db:migrate`). The app connects as `DATABASE_URL` (RLS applies); migrations use `DATABASE_ADMIN_URL`. |
| Files | `storage/{schoolId}/…` | Local disk in development; an S3-compatible bucket in production. Files are only served through signed links that expire. Exports are kept under `storage/{schoolId}/exports/`. |

**Region.** Everything (database, bucket, backups, logs) stays in an Indian cloud region, for
example Mumbai with backup copies in Hyderabad. Nothing is copied outside India, including
support tooling and log shipping.

**Settings** (see `.env.example`): `DATABASE_URL`, `DATABASE_ADMIN_URL`, `AUTH_SECRET`,
`FILES_SECRET`, `APP_URL`, `WEBAUTHN_APP_ORIGINS`, `OTP_PROVIDER`, `SMS_PROVIDER`,
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SECRETS_KEY`, `PAYMENTS_TEST_GATEWAY`. Keep secrets in the cloud's secret
manager, never in the repository. Rotating `AUTH_SECRET` signs everyone out; rotating
`FILES_SECRET` only breaks links already handed out (they last minutes).

**Alerts on phones (web push).** Make the VAPID pair once with `npm run push:keys` and never
rotate it casually: every phone's subscription is tied to the public key, so a new pair stops
alerts on every phone until each person turns them on again (the app offers it on the home
screen). `VAPID_SUBJECT` is the ops team's `mailto:` address; push services write there about
problems. The server only sends to the browsers' own push services (Google, Mozilla, Microsoft,
Apple); `WEB_PUSH_EXTRA_HOSTS` adds a host for a local test push service and must stay empty in
production. Without the pair, pushes are written to the server log and SMS and the in-app list
work as usual.

**Online fee payments (Razorpay).** Each school takes payments into its own Razorpay account;
VPS never holds the money.
- `SECRETS_KEY` (32 or more random characters) encrypts each school's key secret and webhook
  secret in `fee_gateways`. They are never shown again, not even to the school. Without it, the
  setup page says online payment can't be switched on yet. Keep it in the secret manager
  and don't rotate it: a new key means every school types its Razorpay keys again (the old
  rows can't be read).
- A school sets it up in Admin → Fee setup → Online payment: Key ID and Key secret from the
  Razorpay dashboard, then a webhook in Razorpay pointing at
  `{APP_URL}/api/webhooks/razorpay/{schoolId}` (the page shows the address with a copy button)
  with the events `payment.captured` and `order.paid` and a secret of their choosing, entered on
  the same page.
- A payment is recorded once, by whichever comes first: the parent's phone (a signed
  confirmation), the webhook, or the worker's check every 5 minutes, which asks Razorpay about
  orders left open (the phone lost signal) and closes orders nobody paid within a day.
- The webhook answers 400 to a body not signed with that school's secret, and 200 otherwise
  (Razorpay retries anything else). A run of 400s in the log means the secret in Razorpay and in
  the school's setup differ.
- `PAYMENTS_TEST_GATEWAY=on` offers a built-in test gateway (a "Pay" and "Fail" page, no money)
  for development, the demo and the automated tests. It must stay empty in production; with it
  empty, the test gateway can't be chosen and orders made with it can't be paid.

---

## 2. Backups

**Target:** lose at most 5 minutes of data (RPO) and be back within 4 hours (RTO).

### Database
- **Managed PostgreSQL** (preferred): turn on automated daily snapshots and point-in-time
  recovery, keep them **35 days**, encrypt them with a customer-managed key, and copy
  snapshots to the second Indian region daily.
- **Self-managed:** pgBackRest with an encrypted repository (`repo1-cipher-type=aes-256-cbc`),
  a full backup weekly, a differential daily, and continuous WAL archiving
  (`archive_mode=on`, `archive_command='pgbackrest --stanza=vps archive-push %p'`).
  Keep 5 full backups (`repo1-retention-full=5`), so about 35 days, in a bucket in the second region.

### Files
- Turn on bucket versioning and same-country replication. Keep old versions **35 days**, then
  let the lifecycle rule remove them. Encrypt at rest with the same key policy as the database.

### Checks
- Alert when the newest database backup is more than 26 hours old, or WAL archiving has been
  failing for 15 minutes.
- **Restore drill, monthly:** restore the database to a scratch instance at a chosen time,
  run `npm run db:migrate` against it (this re-applies row-level security), sign in to the
  admin panel of one school, and compare row counts with production for that time. Note the
  time taken and any problems in the drill log.

---

## 3. Restoring

### The whole service (bad deploy, corrupted data, lost database)
1. Stop the worker first, so it doesn't send alerts from half-restored data.
2. Restore the database to the last good moment (point-in-time) into a **new** instance; keep
   the broken one for investigation.
3. Run `npm run db:migrate` against it.
4. Point `DATABASE_URL` / `DATABASE_ADMIN_URL` at it and restart the web servers.
5. Check one school's dashboard, a teacher's register and a parent's app.
6. Start the worker. Outbox events written after the restore point are gone; anything
   people did in that window must be redone, so tell affected schools what time the data
   was restored to.

### One school's data (a school deleted records by mistake)
Never restore one school over the live database.
1. Restore a copy of the database to a scratch instance at the time before the mistake.
2. Against the scratch instance, run `npm run ops:export -- <CODE> "<who asked>"`. This writes
   a full export of that school as it was then (CSV per table and its files).
3. Hand the CSVs for the affected records to the school, or re-enter them with the school's
   own import screens (students and staff import from Excel). Re-adding rows straight into
   the live database bypasses the app's checks and audit log; do it only with a second person
   reviewing, and write it to the school's audit log.
4. Delete the scratch instance.

---

## 4. A school's data export (on request)

Doc: "a full export of one school on request". It is built in, so it rarely needs VPS:

- **The school itself:** Admin panel → Settings → **School data** → *Make an export*. Needs the
  *Download all school data* permission (principals have it). Ready in a minute or two.
- **VPS on the school's behalf:** Platform console → the school → **Export**, with a reason
  (e.g. "Principal's email of 9 December"). The download link is under *School data* on the
  same page.
- **From the command line** (very large schools, or after a restore):
  `npm run ops:export -- STANTHONY "Principal's email of 9 December"`.

What is in it: one CSV per table with a header row (students, guardians, staff, classes,
attendance, timetable, diary, marks, notices, requests, the school's audit log and more),
`people/users.csv` (the names, mobiles and emails of the school's staff and parents),
`school.csv`, every uploaded file under `files/`, a `README.txt` and a `manifest.json` with row
counts. Passwords, PINs and sign-in tokens are never exported. Rows are read with the school's
own row-level security, so another school's data cannot get in.

Each export can be downloaded for **7 days**; then the worker deletes the file. Every request
and every download is written to the school's audit log (`data.export_requested`,
`data.export_downloaded`). Send the file only to the school's principal or someone they name
in writing, never as an email attachment: share the download, or a link from the school's own
storage.

---

## 5. Deleting a school's data (on request)

Doc (DPDP): "export or deletion of a school's data on request". The school decides; VPS
processes the data on its behalf and carries the deletion out.

1. **Get it in writing** from the principal or the school's management, from the school's
   registered email or on letterhead. Check it against the contract (notice period, dues).
2. **Suspend the school** (console → the school → *Suspend*). Staff are signed out and the
   apps stop working for that school.
3. **Make a final export** and give it to the school (section 4).
4. **Schedule the deletion** (console → the school → *Delete school data*). Needs the
   `platform.schools.delete` permission (super admins). Give who asked and how, and type the
   school code. The school's page and the schools list show the date, **30 days** ahead.
   Reactivating is blocked while a deletion is scheduled. *Cancel deletion* calls it off.
5. **The worker deletes it when due:** every row of the school (through the database's
   cascading keys), its files and exports, and the logins of people who belong to no other
   school. A parent or teacher who is also at another school keeps their login and that
   school's access. One line stays in the platform audit log (`school.deleted`) with the
   school's name and code, who scheduled it, why, and counts. Nothing else.
6. **Backups** still hold the data until they roll off (35 days). Do not restore a deleted
   school from them, except for a full-service restore (section 3), after which you schedule
   the deletion again at once.
7. **Confirm in writing** to the school: the date the data was deleted, and the date the last
   backup holding it expires.

---

## 6. Breach response

A breach is any unauthorised access to, or loss of, personal data: a leak between schools,
a stolen login used to read data, a lost laptop with an export, data sent to the wrong
parent, ransomware. When in doubt, treat it as one.

**Roles:** *Incident lead* (the on-call engineer until handed over), *Privacy contact*
(talks to schools and regulators), *Scribe* (keeps the timeline). Small team: one person may
hold two roles, never all three.

### Within the first hour: contain
1. Open an incident channel and start the timeline: who noticed what, and when (exact times).
2. Stop the leak: revert the deploy, switch the affected module off for the school (console →
   Modules), suspend a school if needed (signs its staff out), or sign out a person from every
   device. Rotate any secret that may be exposed (`AUTH_SECRET` signs everyone out).
3. **Preserve evidence:** don't delete logs or rows. Snapshot the database; export the audit
   log for the affected schools (console → Audit log, filter by school).

### Within 6 hours: report to CERT-In
Indian service providers must report notable cyber incidents (including data breaches and
unauthorised access) to CERT-In within **6 hours of noticing them** (CERT-In directions of
28 April 2022). Send what is known; update later.

### Within 24 hours: assess and tell the schools
4. Work out **which schools, which people and which data** (names, mobiles, marks, photos,
   health details such as blood group). The audit log shows who saw and changed what;
   `npm test` runs the isolation suites, which show whether a leak between schools is still possible.
5. **Tell each affected school's principal** (they are the data fiduciary), in writing:
   what happened, when, what data and roughly how many people, what has been done, what they
   should do, and who to call. Use the template below. Don't wait for the full picture;
   send updates.
6. Under the DPDP Rules 2025 the school must tell each affected parent or staff member
   **without delay**, and inform the Data Protection Board without delay, with a detailed
   report **within 72 hours**. Offer the school drafted wording (English and Hindi) and the
   facts they need. VPS's data processing agreement with each school says VPS helps with this.

### Afterwards
7. Fix the cause, add a test that would have caught it (for a leak between schools, extend
   `tests/api-isolation.test.ts` or `tests/tenant-isolation.test.ts`), and write a short
   review within two weeks: timeline, cause, impact, what changes. Share it with the
   affected schools.
8. Keep the incident record, the notices sent and the review for at least 3 years.

### Template: notice to a school
> Subject: Data incident affecting [School name]
>
> Dear [Principal],
>
> On [date, time] we found that [what happened, in one or two plain sentences]. It affected
> [kinds of data] of about [number] [students/parents/staff] at your school, between
> [start] and [end].
>
> We have [what was done: closed the gap, signed people out, etc.]. We have reported it to
> CERT-In. We have found no sign that [any further harm], and will tell you at once if that
> changes.
>
> As the school, you may need to inform the affected families and the Data Protection Board.
> We have attached a draft notice in English and Hindi, and the details the Board asks for.
>
> Contact: [name, mobile, email], any time.

---

## 7. Routine

| When | What |
|---|---|
| Daily | Check the worker is running (its log prints each pass) and the backup alert is quiet. |
| Weekly | Look at failed exports (console → schools) and failed SMS/push deliveries. Search the worker log for `[fees] could not check order` and the web log for webhook 400s. |
| Monthly | Restore drill (section 2). Review who has platform roles; remove leavers the same day. |
| Each release | `npm run typecheck`, `npm run lint`, `npm test` (includes both isolation suites) and `npm run build` pass in CI before deploy. |
| Yearly | Rotate `AUTH_SECRET` and `FILES_SECRET` in a quiet week (never `SECRETS_KEY`, see section 1); review this runbook. |
