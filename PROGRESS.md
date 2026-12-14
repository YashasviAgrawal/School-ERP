# VPS School ERP — Progress & Change Tracker

This file tracks **what has been built, what changed, and what is still pending**. The full scope and checklists live in [`PLAN.md`](./PLAN.md).

Legend: ✅ done · 🟡 in progress / partial · ⬜ pending · ⏭️ deferred (later phase)

## Module status

| # | Module | Status | Notes |
|---|---|---|---|
| 1 | Project Foundation, Multi-tenant Core & Design System | ✅ | i18n dictionaries moved to cross-cutting work |
| 2 | Identity, Login & App Scope | ✅ | Optional student login was added later (cross-cutting; off by default, the school picks the classes) |
| 3 | Roles & Permissions (RBAC) ★ | ✅ | The Accountant role arrived with Fees (Module 11) |
| 4 | Platform Console & New-School Onboarding | ✅ | Full data export and deletion on request were added later (cross-cutting) |
| 5 | Academic Spine & Sessions | ✅ | The parent app has its own year picker for past years (read-only); moving a student between sections is on the student profile (Module 6) |
| 6 | People: Students, Staff & Guardians | ✅ | Parent correction requests are sent from Module 10; attendance/marks tabs fill in with Modules 7 and 9 |
| 7 | Academic Calendar & Attendance | ✅ | Exam papers reach the calendar with Module 9 (`DateSheetPublished`); leave requests are sent from Module 10 (`LeaveApproved` is already handled) |
| 8 | Timetable & Diary | ✅ | Copying one section's timetable onto another is left out (every lesson would clash); test dates on the diary arrive with Module 9 |
| 9 | Tests, Exams, Marks & Report Cards | ✅ | Report card templates beyond CBSE marks-and-grades (co-scholastic areas, remarks per subject) can be added per board later |
| 10 | Announcements, Parent Requests & Notification Centre | ✅ | Alerts reach the installed apps by web push (added later, cross-cutting); native apps' FCM tokens are kept and logged until the FCM key is set up; Hindi wording covers alerts; the parent and teacher screens are in Hindi too |
| 11 | Fees | ✅ | Built after the first build as an optional module (Premium plan); online payment through each school's own Razorpay account |

## Change log

_Newest first. Each entry: date · module · what changed._

### 2026-12-10 · Module 11 — Fees
- **Doc:**
  - "Fees (later phase)": "fee heads (tuition, transport, admission, exam, late fine), structures per class, concessions, instalments, online payment and receipts. It plugs in as one more module on the same spine (student enrollment for a session)".
  - Module table: created by "Admin or accountant"; teacher app "None"; parent app "Dues, online payment, receipts"; admin panel "Fee structures, collection".
  - Roles: "create custom roles such as Accountant".
  - Built as the doc's Phase 3 item, after Modules 1–10 and the cross-cutting work. It is a module a school switches on (Premium plan), so schools that don't use it see nothing new.
- **Setting up (admin panel → Fees → Fee setup and Fee structures):**
  - Fee heads: tuition, transport, admission, exam and late fine to start with. Rename, add or archive them; a head can be optional (transport), switched on per student.
  - A structure per class and session: a grid of instalments × heads.
    - A plan maker for monthly, quarterly, half-yearly or yearly instalments with the due day; fill a row across; copy a class's structure to other classes.
    - Save, then publish; parents of that class are told. Unpublishing asks first.
    - Once something is paid, an amount can't drop below it (the cell shows a lock), and leaving with unsaved changes warns.
  - Concessions: a percentage or a fixed amount, on chosen heads (Sibling 10%, Staff ward 50%, Merit ₹1,000 in the demo), given per student per session with a note.
  - Late fine: none, flat, or per day after grace days, with a cap. Receipt prefix (default the school code). Reminder days before the due date, and the overdue reminder.
  - Online payment: Razorpay Key ID and Key secret, and the webhook address to copy into Razorpay with its secret. Secrets are encrypted under `SECRETS_KEY` and never shown again.
- **At the counter (Collect fee):**
  - Find a student by name or admission number, tick instalments (oldest first, in order), and see each head, the fine and the total.
  - Cash, cheque (its number is required), UPI, card or bank transfer. The amount can be part of what is owed; it is applied oldest first. A future date or more than is due is refused.
  - Waive the late fine with a reason (needs `fees.concession`).
  - The receipt is numbered per school and session (`SAPS/2026-27/00816`), opens as a PDF, and the parents are told at once.
  - Cancelling a receipt (`fees.cancel`) needs a reason; it keeps its number, shows as cancelled, and the dues come back.
- **Admin screens:**
  - Overview: collected today and this month, still due, overdue, collection by class, and the latest receipts.
  - A student's fee page: instalments, optional heads, concessions, receipts, and Collect.
  - Receipts: by date, mode and class, with PDF and Excel.
  - Dues: overdue, due or all, by class, with search, totals, Excel, and Remind for ticked families.
  - The menu shows Fees only when the module is on, each item by its own permission.
- **Roles:**
  - Permissions `fees.view`, `fees.collect`, `fees.manage`, `fees.concession` and `fees.cancel`.
  - A new default role, **Accountant** (view, collect, manage). The principal and the school admin hold all five.
  - Every change, receipt, cancellation, concession, waiver and reminder is audited.
- **Parent app (More → Fees, and a home card):**
  - The top card shows what to pay now: Overdue (with "includes late fine ₹300"), Due now, or Next, with one Pay button.
  - The year's instalments: each one expands to its heads, fine, what was paid and what is left. Tick several and pay together. They pay in order, so ticking a later one ticks the earlier ones.
  - Arrears from last year show first, each with its own Pay.
  - Receipts for the year, each with its own page and a PDF. After paying, a "Payment received" banner shows on the receipt.
  - A school that doesn't take fees online shows "Pay at the school office". A school without Fees shows that it isn't used.
  - The home card shows only when something is overdue or due within 15 days.
  - English and Hindi; a help clip for the Fees screen.
  - A student's own login doesn't see fees: no card, no menu row, the page redirects, and receipts answer 403.
- **Paying online:**
  - The app asks the server for an order for the chosen instalments. The amount is worked out on the server, never taken from the phone.
  - Razorpay's checkout opens in the school's colour. Its answer is confirmed on the server by its signature, and the receipt opens.
  - If the phone loses signal after paying, the webhook (`/api/webhooks/razorpay/{schoolId}`) or the worker's check every 5 minutes records it.
  - Whichever of the three comes first records the payment, and the others find it already recorded, so it is never counted twice. A payment that arrives for instalments paid at the counter in the meantime is still recorded, since the money was taken; the student's fee page and the counter show the extra as "paid ahead".
  - An order nobody pays closes after a day; one left open is shown as "Payment in progress" for 30 minutes.
  - A test gateway (`PAYMENTS_TEST_GATEWAY=on`, no money) gives a Pay and Fail page for development, the demo and the tests.
- **Reminders:**
  - Parents get one reminder a few days before an instalment is due (school setting, 3 by default) and one the day after it falls overdue, with the fine.
  - They go between 9 am and 8 pm school time, in each parent's language, and once only.
  - The office can remind ticked families from the dues list, at most once a day each.
- **REST (family surface):**
  - `GET /students/{id}/fees`;
  - `GET …/fees/receipts/{receiptId}` and `/pdf`;
  - `POST …/fees/orders` (idempotent, answers the Razorpay or test checkout);
  - `GET …/fees/orders/{orderId}`;
  - `POST …/fees/orders/{orderId}/confirm`.
  - Each takes `?session=` for past years; the changelog lists them and the four new alert types. The specs compare as additive only.
  - The webhook sits outside the versioned API, since Razorpay calls it, not an app.
- **Data:**
  - 14 tables (migration 0014), each with `school_id` and row-level security. Amounts are whole rupees.
  - Dues are worked out from the structure, the student's heads and concessions, the payments and the fine rule, never stored, so a change to a structure or a concession shows everywhere at once.
- **Demo:**
  - St. Anthony's has Fees on, with quarterly structures for every class (tuition from ₹4,500 a quarter, rising ₹300 a class, admission ₹5,000 and exam ₹750 in Q1 and Q3, transport ₹2,100), all published.
  - Transport for about a quarter of the students and for Aarav; the sibling concession for Diya; the staff ward concession for a few.
  - 815 receipts (₹59,95,050) collected in date order over the year; a per-day late fine of ₹10 after 5 days, up to ₹300.
  - Pooja Nair is the Accountant.
  - Aarav has paid two quarters, so his October quarter shows overdue with the full fine; Diya has paid three.
- **Fixed on the way:**
  - The webhook first sat under `/api/payments/v1`, where the contract check rightly asked for a spec; it moved to `/api/webhooks/razorpay/{schoolId}`.
  - A wrong signature from the app now answers 422 (as the spec says) and tells the parent the receipt will show within minutes if money was taken.
  - An order for an instalment that isn't the child's answers 404 instead of "nothing due".
- **Tests:**
  - `tests/fees.test.ts` (32):
    - the dues engine: admission for new admissions only, transport at the student's own amount, the sibling concession, a child who joins late, the late fine after grace days and its cap;
    - structures: a draft parents can't see, date and name checks, publishing tells the parents, copying, and the guard on paid instalments and amounts;
    - collection: part payments oldest head first, refusals, the fine waived, receipt numbers in order, cancelling, the PDF, the day's sum;
    - permissions (an accountant collects but can't waive or cancel) and each school's own scope;
    - online: off until set up, the secret kept encrypted, oldest instalment first, the signature checked once, the reconcile job, the webhook, the test gateway on development servers only;
    - the parent's REST calls end to end, including a student login refused;
    - reminders before the due date (once) and the office's reminder (once a day).
  - `tests/api-isolation.test.ts`: every new endpoint with a School A login against School B's student, receipt and order. A school's webhook takes only bodies signed with its own secret.
  - Full suite: 24 files, 382 tests. Types, lint and `npm run api:check` are clean.
- **Browser-checked:**
  - **Office (principal):**
    - overview, structures and the grid, setup;
    - the dues list (153 overdue), with Remind ("Reminder sent to 2 families");
    - collected at the counter (receipt PDF opens), and both Excel exports.
  - **Parent (Anita, Aarav):**
    - the home card "October quarter, due 10 Oct 2026, ₹10,350"; More → Fees;
    - "Overdue ₹10,350, includes late fine ₹300"; ticking the next quarter gave "Pay ₹19,650 · 2 instalments";
    - paid at the test gateway: the receipt with the "Payment received" banner, and the PDF; the top card moved on to "Next ₹9,300, January quarter";
    - the page in Hindi.
  - **Others:** Kabir's school (no Fees) shows "Not used by the school". Aarav's own student login sees no fees anywhere.
  - No console errors. The demo payments made during the check were removed afterwards.

### 2026-12-10 · Cross-cutting — Alerts on the phone (web push)
- **Doc:**
  - Notification centre: "Delivered as a push notification and kept in an in-app list; SMS fallback for urgent ones".
  - "All alerts go through one Notifications service: push, SMS and the in-app inbox".
  - Events: `StudentMarkedAbsent` → "Alert to the student's parents"; `AnnouncementPublished` → "Push, or SMS if urgent".
  - Data model: `devices` "user, app client, push token, last seen · Push notifications; sign out".
  - Until now every push only went to the server log: nothing ever set a phone's push token.
- **Turning alerts on:**
  - On the home screen of the parent and teacher apps, a card offers "Get alerts on this phone": Turn on, or Not now (asked again after 30 days). The phone asks "Allow" once.
  - Notification settings has a "This phone" card: on or off, Send a test alert, and Turn off.
    - When alerts are blocked in the phone's settings, the card says where to allow them.
    - On an iPhone outside the home screen, it explains to add the app to the home screen first (iOS only gives alerts to home-screen apps).
  - All of it in English and Hindi. The existing mute switches ("What you hear about") still choose which kinds of alert buzz the phone.
  - A student's own login gets no alerts.
- **An alert on the phone:**
  - It shows even when the app is closed, with the app's icon: a school's own app shows the school's icon. A small white badge goes in the Android status bar.
  - It is in the person's language. Urgent ones (absences, urgent notices) wake the phone.
  - A tap opens `/{app}/notifications/open/{id}`, as a tap in the in-app list does: the notification is marked read, the parent app switches to the child it is about, a teacher in two schools is switched to that school, and the exact item opens.
- **Who gets what:**
  - Each alert goes only to the app it is for: a parent alert never shows in the teacher app of a person who is both. A school's own parent app gets only that school's alerts.
  - Only phones still signed in get alerts. Signing out, a session that ran out, or five wrong PINs stop them, though the browser keeps its subscription. Signing in again on the same phone brings them back without asking.
  - One subscription belongs to one sign-in: if someone else signs in on a phone, the subscription moves to them, so the last person's alerts stop showing there.
  - A phone whose push service says it is gone (the app was removed, or alerts turned off in the phone's settings) is forgotten.
- **How it works:**
  - Standard web push, with no third-party account:
    - each alert is encrypted to the phone's own keys (RFC 8291, aes128gcm), so Google's or Apple's push service can't read it;
    - it is signed with the school system's own key (VAPID, RFC 8292), so no one else can send to our subscribers.
  - Built on Node's crypto and `jose` (already used for tokens). The encryption reproduces the RFC's worked example byte for byte.
  - The server only ever sends to the browsers' own push services (Google, Mozilla, Microsoft, Apple), so a made-up subscription can't make it call an address inside our network.
  - Deliveries record which app an alert is for, its title and text, and the inbox item a tap opens (migration 0013). The delivery job sends ten at a time.
  - Native apps: `PUT /me/push` also takes an FCM token, which is logged until the FCM key is set up.
  - The service worker shows the alert, opens only the app's own pages from a tap, and renews the subscription when the browser rotates it.
  - REST (teacher and family):
    - `GET`, `PUT` and `DELETE /me/push`, and `POST /me/push/test` (5 in 15 minutes);
    - `GET /config` answers `webPushKey`.
  - Changelogs updated; the specs compare as additive only. `npm run push:keys` makes the key pair. README and the runbook explain the keys and why the pair stays fixed.
- **Fixed on the way:** the installed apps' pages had lost their browser-tab icon (the app metadata replaced the site's icon link), so browsers asked for a `/favicon.ico` that doesn't exist. The tab icon is listed again.
- **Tests:** `tests/push.test.ts` (16), four more in `tests/pwa.test.ts`, and the isolation suite.
  - Cryptography:
    - the RFC 8291 worked example, byte for byte;
    - the VAPID token checked with our public key (audience, 12 hours, contact);
    - only the browsers' push services are allowed (no internal address, port, login in the address or look-alike host).
  - Turning on and off: a subscription is kept on this phone and removed. Unreal keys and addresses that aren't push services are refused. A subscription moves to the new sign-in on the same phone. FCM tokens are kept. The server says when push isn't set up, and the config hands out the key. A student's login is refused.
  - Delivery, through a push service on the test machine that decrypts with the phone's own key:
    - the alert arrives encrypted and signed, with the open link, and the push service can't read it;
    - Hindi for a Hindi reader; urgent alerts wake the phone;
    - only the app it is for: the common app and the school's own app get School A's alert, School B's reaches only the common app, and a teacher alert only the teacher app;
    - muted alerts aren't sent, but urgent ones are;
    - nothing goes to a signed-out phone or one whose session ran out;
    - a failing push service is recorded, and a gone one is forgotten.
  - The test alert, its limit, and opening only one's own notification (a link outside the app is never followed).
  - Service worker:
    - it shows the alert with its icon and badge;
    - a tap never leaves the app, and pictures come only from the app;
    - a tap opens the item in the app's open window, or a new one;
    - the badge icon.
  - Full suite: 23 files, 347 tests.
- **Browser-checked on a production build** (full Chromium; headless Chrome can't reach a real push service, so the browser's subscription pointed at a stand-in push service that decrypted with the phone's key):
  - **Parent (Pixel 7):**
    - The home offer read "Get alerts on this phone · Know at once when your child is marked absent, and when homework or notices arrive". Turn on worked, and the offer went away.
    - The settings card read "On. Absences, homework and notices reach you even when the app is closed."
    - Send a test alert arrived encrypted and signed ("Alerts are working"). Handed to the real service worker, the phone showed it with the app's icon and badge.
    - An absence alert for Aarav arrived marked urgent (urgency high, kept 4 hours) and showed. Opened while Diya was on screen, its link marked it read, switched to Aarav and opened his December attendance.
    - After signing out, the next alert sent nothing. Signing in again brought alerts back without asking.
  - **Teacher (Pixel 7):** the home offer ("when a parent sends a request, or marks come back to you"), turning on, a test alert with the teacher app's icon, and turning off (the server forgot the phone).
  - **iPhone in Safari:** no offer, and the card explains adding the app to the home screen first.
  - **In Hindi:** the offer "इस फ़ोन पर अलर्ट पाएँ" and the card "बंद। चालू करें, ताकि…" with "अलर्ट चालू करें".
  - No console errors and no failed requests once the tab icon was fixed. The demo data was put back afterwards.

### 2026-12-10 · Cross-cutting — Optional student login
- **Doc:**
  - Login methods: "Student (optional, senior classes) · Admission number + password set by the parent · Sees only their own record, no switcher".
  - What each app shows: "Student (optional) · Own record · View only".
  - Open decision: "Student login: a separate login for senior students, or parent login only?"
  - Built as the plan decided: off by default, and each school chooses.
- **The school decides** (Settings → Sign-in):
  - "Students can sign in" stays off until the school turns it on.
  - Then "Student login is for" picks the classes: Class 6 and up, Class 9 and up (the default), Class 11 and up, or every class. It goes by the wing of the student's class this year (middle, secondary, senior secondary).
- **A parent sets it up** on the child's profile in the parent app (Student login).
  - The card shows whether the login is on, "Signs in with Admission no. SA140901", who set the password and when, and when the child last signed in.
  - Setting a password turns the login on. The password needs at least 8 characters with letters and numbers, and can't be the admission number. Both copies must match, and there is a show/hide button.
  - Changing the password signs the child out on every phone. **Turn off** asks first, then signs the child out everywhere.
  - Either parent can do this. Only a child whose class is included gets the card.
  - The school's own parent app doesn't show the school code; the common app does.
- **The student signs in** from "Student? Sign in here" on the parent app's login: admission number (any case) and password. The common app also asks for the school code; a school's own app never does, and only ever signs in to its own school.
  - A wrong password and an unknown admission number get the same answer, and take the same time.
  - Eight tries per student and fifty per network in 15 minutes, then a wait.
  - A school's own app with student login off says so, instead of showing the form.
- **What the student sees:** the parent app, cut down to their own record, read-only.
  - The school's mark, "Hello, Aarav · Class 7-B" and a "Student" badge. No child switcher, no bell, no app lock and no tour.
  - Tabs: Home, Diary, Results, Timetable, More. Homework, marks, report cards, attendance and the calendar, in English or Hindi.
  - No notices, requests, notifications or privacy notice: these belong to parents. Every write button is gone, and the server refuses writes as well.
  - Signing out goes back to the student sign-in.
- **The parent and the school stay in charge:**
  - The login checks the setting, the class, that the student hasn't left, and that the school isn't suspended. It checks again at every token refresh (15 minutes), so turning it off, a class change or leaving takes effect without anyone signing out.
  - The office sees the login on the student's Parents tab (who set it, when, last sign-in) and can turn it off. That is logged as the office.
  - Each change is in the audit log: `student_login.turned_on`, `password_changed`, `turned_off`.
- **How it works:**
  - A student with a login gets an account of their own: a name and no mobile, so OTP can't reach it. It is linked through the new `student_logins` table (`self_read` under RLS).
  - The token is for the family surface, with that one student and `knd: "student"`.
  - In `api()`, a student token is refused any write on the family surface (`STUDENT_READ_ONLY`), and any parents-only route (`PARENTS_ONLY`). The screens use the same `readOnly` flag as past years and former students.
  - REST:
    - `POST /api/auth/v1/student/login`;
    - `GET`, `PUT` and `DELETE /api/family/v1/students/{id}/login` (parents only);
    - `GET /me/children` now answers `kind`.
  - Changelogs updated; the specs compare as additive only.
- **Changed:**
  - The unused `students.portal_password_hash` column is replaced by `student_logins` (migration 0012).
  - The sign-in forms' labels are now tied to their fields (`htmlFor`), so screen readers read them and tapping a label focuses its box.
  - Deleting a school also removes its students' logins.
  - Seed: St. Anthony's has student login on from Class 6. Aarav (7-B) can sign in with SA140901 and the password Aarav2026, set by his mother. Diya (Class 3) is not included.
- **Tests:** `tests/student-login.test.ts` (20), plus two in the isolation suite.
  - Whether a child can have a login: off until the school turns it on, then only for the chosen classes, and refused with the reason.
  - The password rules. Turning it on creates the account and logs it. Not for a parent of another school's child.
  - Sign-in: any case; the common app with the school code; a school's own app without one, only ever to its own school; the same answer for a wrong password and an unknown number.
  - A student's own login:
    - sees only themselves;
    - reads homework, marks and attendance;
    - can't send or change anything;
    - doesn't get requests, notices, the privacy notice or the login controls;
    - can't reach another student, even with a token that names one.
  - A new password signs the child out everywhere. Turning it off (by the school, a parent or the office) ends sessions at the next refresh and stops sign-in. A student who has left can't sign in. Too many wrong passwords are slowed down.
  - Isolation suite: a student login opens only its own school, through the common and branded apps, and a parent manages only their own child's login. Both new routes are in the coverage list.
  - Full suite: 22 files, 327 tests.
- **Browser-checked on a production build** (Pixel 7 for the parent and student, 1440 px for the admin):
  - **The link:** "Student? Sign in here" shows on the common login and on St. Anthony's own app, but not on Green Valley's (off).
  - **Parent (Anita):**
    - Aarav's card read "On · Signs in with Admission no. SA140901 · Password set by Anita Gupta (you) on 10 Dec". Diya (Class 3) has no card.
    - Mismatched passwords showed "The two passwords don't match."
    - Changing the password worked.
  - **Student:**
    - Signed in with a lowercase admission number. A wrong password showed "The admission number or password is not correct."
    - The header, the five tabs, no notices on home, and no "seen" button in the diary.
    - Requests, notices, notifications and privacy all go back home. Their own profile has no login card and no "Something wrong?".
    - In Hindi: "नमस्ते, Aarav · कक्षा 7-B" with the badge "छात्र", the tabs and the read-only note.
    - Sign-out lands on the student sign-in.
  - **Admin:** the box on Aarav's Parents tab read "On · Last signed in 10 Dec". Turn off showed "Off. A parent can turn it on in the parent app"; the parent's card then showed Off with "Set a password". The new setting shows under Sign-in.
  - No console errors. The demo data was put back afterwards.

### 2026-12-10 · Cross-cutting — Installable apps that work offline
- **Doc: "fast on low-end Android phones and slow networks; attendance and marks entry work offline", attendance "Works offline: saved on the phone and sent when the network returns", and "School-branded app builds" (the app's name, icon and colours; "A branded app opens straight to its school's login").** The register and marks screens already kept unsent work on the phone. Now the apps themselves open with no network.
  - **Install:** the teacher app and the parent app each have their own manifest and home-screen icons (PNG, 192 and 512 px, plus maskable versions and an Apple touch icon), drawn on the server: the VPS mark with a tick for the teacher app and a heart for the parent app. A school's own parent link (`/family/login?school=CODE`) installs as that school's app, with its name ("St. Anthony's"), colour and logo, or its initials when there is no logo. Opened signed out, it lands on that school's login. **More → Install the app** installs in one tap where the browser offers it (Android Chrome); on an iPhone it shows the three Safari steps.
  - **Offline:** a service worker for each app (`public/sw.js`, scoped to `/teacher` or `/family`).
    - Pages come from the network when there is one, so nothing goes stale while online. The last copy of each page opened is kept for when there isn't, along with the code it runs on.
    - A class teacher's registers for today are fetched ahead into the phone (at most every 20 minutes), so the morning register opens in a classroom with no signal.
    - A page never opened on the phone shows a friendly "You're offline" page in English and Hindi.
    - Writes, the API and files always go to the network; registers submitted offline still wait in the outbox and go when the network returns.
  - **Privacy and the app lock:**
    - Signing out (or the session ending) deletes the saved pages.
    - On a phone with a PIN, the lock holds offline too. Once the app has been away for the lock time, a saved page is not shown; a "The app is locked" page asks to reconnect and enter the PIN.
    - The admin panel and the console are not installable and keep nothing.
  - **A register left open past midnight** (or a copy saved yesterday) now says "A new day has started" and won't take marks for the wrong day. "Open today's register" loads today's from the school. This could already happen to a page left open overnight, before offline support.
- **Tests:** `tests/pwa.test.ts` (17).
  - Manifests: the teacher app, the common parent app and a school's own. A suspended school, a school without its own app and a made-up code all get the common app.
  - Short home-screen labels.
  - Icons are real PNGs of the right size, and odd sizes are refused.
  - A signed-out school app opens on that school's login.
  - The service worker itself, run against a fake network and cache:
    - it keeps the fallback pages and their code from install;
    - network first, then the saved copy offline;
    - it keeps the app's code;
    - the lock offline after 15 minutes away (and never without a PIN);
    - sign-out forgets everything;
    - it keeps no login, PIN, error or redirect page;
    - it leaves writes, the API, files and the other app alone;
    - old versions are cleared per app;
    - registers are fetched ahead with their code, and no more often than every 20 minutes.
  - Breaking the lock rule or the sign-out rule fails the tests.
- **Browser-checked on a production build:**
  - **Teacher (Pixel 7):** signed in. The worker installed with scope `/teacher` and kept the 7-B register for today, plus 24 code files. Offline, the register opened and could be marked. Submitted offline: "Saved on this phone", one register in the outbox. Back online, it reached the school (18 records), then was removed from the demo data.
  - **Offline, a page never opened:** showed the offline page.
  - **Phone clock moved past midnight:** "A new day has started".
  - **Signing out:** left only the offline and locked pages.
  - **iPhone:** the branded login names its own manifest and icon. More showed "Add to your home screen" with the Safari steps. The parent app's worker is scoped to `/family`.
  - No console errors, apart from the router's background prefetches failing while offline.
- **Changed:** the root `app/manifest.ts` (one manifest that pointed everything at the parent app) is replaced by one per app. The school-logo reading moved to `src/server/core/platform/logo.ts` so the icons and the logo route share it.

### 2026-12-10 · Cross-cutting — OpenAPI specs, typed api-client and contract tests
- **Doc, "Versioning rules": "Each version has an OpenAPI spec in the repository. The typed api-client package is generated from it, and each surface keeps a changelog. Contract tests in CI fail any change that breaks a published spec."** Done for all five REST surfaces: `auth`, `platform`, `admin`, `teacher` and `family`, each at v1, 61 operations in all.
  - **One source:** each operation is described once in zod (`src/server/api/contract/*.ts`: path, method, parameters, body, answer, the errors it can give, whether it takes an `Idempotency-Key`). The routes now validate their bodies with these same schemas, so the spec can't drift from what the server accepts.
  - **`npm run api:spec`** writes `openapi/{surface}/v1.json` (OpenAPI 3.1, with the shared headers, error answers and bearer login) and the typed client in `packages/api-client`. It refuses to write a change that would break the spec already published.
  - **Typed client** (`@vps/api-client`): `createClient("family.v1", { baseUrl, clientId, appVersion, language, token })`, then `call("getAttendance", { params: { studentId }, query: { month } })`, typed end to end from the spec. It sends the app headers, adds an `Idempotency-Key` to every submit action, throws one `ApiError`, and reports once when the server says the version is retiring.
  - **Changelogs** beside each spec (`openapi/{surface}/CHANGELOG.md`), plus `openapi/README.md` on the conventions and how to make an additive or a breaking change.
- **Doc: "A deprecated version answers with Deprecation and Sunset headers; the admin panel shows a banner."** Versions now live in one registry (`src/server/api/versions.ts`). Every answer carries `X-API-Version`. When a version is marked deprecated, every answer from it adds `Deprecation`, `Sunset` and a `Link` to its successor, and the admin panel shows a banner in plain words, for example "Older versions of the teacher app stop working on 1 Apr 2028. Ask teachers to update the app before then." Nothing shows today: every version is current.
- **Contract tests:**
  - Every REST call the test suite makes (all 20 files) is checked against the published JSON files. A successful answer must match the operation's schema exactly; a field the spec doesn't list fails too. Any other status must be one the operation documents, in the one error shape. All 61 operations are covered by at least one real successful answer.
  - `tests/api-contract.test.ts` (18): every route file is in a spec and every operation has a route; the specs and client are up to date; ids, summaries and 401s; the breaking-change rules (field removed, made optional, retyped or made nullable in an answer; field made required, value dropped or limit tightened in a request; endpoint removed; token newly needed; new required parameter; `$ref`s and arrays), with additive changes allowed; deprecation headers and the banner list; the typed client with a fake network; and a self-check of the answer checker.
  - Added parent-app runs of the PIN, lock and fingerprint calls, and the teacher and admin inboxes.
- **CI:** a new step, `npm run api:check`. It fails when the committed specs or client are out of date with the contracts, or when anything breaks the specs on the base branch (a pull request's base, or the previous commit on main; the checkout now fetches full history for this).
- **Checked:**
  - A deliberate breaking change (dropping `subject` from the diary answer) is refused and both affected fields are named.
  - With teacher v1 marked deprecated on the dev server, `/api/teacher/v1/config` answered `Deprecation: true`, `Sunset: Sat, 01 Apr 2028 00:00:00 GMT` and `Link: </api/teacher/v2>; rel="successor-version"`, while family v1 answered without them.
  - In the browser, the admin dashboard showed the banner at 1440 px and at phone width, with no console errors. After the registry was put back it is gone.
  - Full suite 288 passed; lint, typecheck and build clean.

### 2026-12-10 · Cross-cutting — Excel export and bulk actions on admin lists
- **Doc, admin panel: "Bulk actions and Excel import and export on every list."** Every record list in the admin panel now has an **Export** button that downloads what the page shows, with its filters, as Excel:
  - **Staff** (employee no., designation, mobile, email, roles, class teacher of, subjects, joining date, status, last sign-in), **Parent requests** (open, closed or all, by kind and route), **Notices** (sent, scheduled or withdrawn, with how many parents were reached, read and acknowledged), **Audit log** (with the search, newest 10,000 entries), **Academic calendar** (the whole session, with the type filter) and **Class tests** (one section or the whole school, with marks entered and status).
  - Already there from earlier modules: students, the attendance register and below-threshold lists, and exam results.
  - One look for all of them (`src/server/core/excel.ts`): a coloured header row that stays put while scrolling, filters on every column, dates as real Excel dates (they sort), times in the school's time zone, and a file name like `STANTHONY-staff-2026-12-10.xlsx`. Every export is written to the school's audit log (`staff.exported`, `requests.exported`, …).
- **Bulk actions,** with one floating toolbar shared by every list (`src/components/common/bulk.tsx`, also now used by the students list):
  - **Staff:** tick cards (or "Select all") → **Export** just those, or **Add a role** to all of them at once. Their other roles stay; people who already have the role are counted and left alone; each person's change is in the audit log. Needs *Manage roles & permissions*.
  - **Parent requests:** tick rows → **Export** just those, or **Approve** them together. Only open leave, certificate and meeting requests are approved in bulk; profile corrections change a child's record and questions need an answer, so those stay to be opened one by one (the dialog says how many and why). Each request is decided on its own, inside a savepoint, so one that can't be approved (for example a class teacher picking an office request) is reported and the rest still go through; parents get the usual notification, and approved leave reaches the register as before.
- **Tests:** `tests/bulk-lists.test.ts` (6): the Excel file's header, frozen row, filters, real dates and India times; adding a role to two staff keeps their roles, does nothing the second time and writes two audit entries; another school's staff or roles can't be reached; a class teacher approves their class's leave but not an office certificate; the office approves the rest while a question, an already-approved request and another school's request are skipped with reasons; empty and oversized batches are refused.
- **Browser-checked** (admin at 1440 px, demo school): staff export (17 rows, 12 columns); ticked two teachers → "2 selected" → export of 2 rows → Add a role → "Office staff added to 2 people" (then undone in the demo data); requests export (4 open); Select all → "Approve 3" (the profile correction left out) → dialog listing the three; approved one leave request → toast, 3 left open; notices (9), audit log (394), calendar (132) and class tests (37) exports open in Excel with the right columns; the audit log shows each export. No console errors.

### 2026-12-09 · Cross-cutting — A school's data: export, deletion, runbook
- **Full export of one school on request** (doc, Security: "a full export of one school on request"; DPDP: "export or deletion of a school's data on request"). One ZIP: a CSV for every table of school data (40 today, found from the database itself, so a new module's tables are included automatically), `people/users.csv` with the names, mobiles and emails of the school's staff and parents, `school.csv`, every uploaded file, a README and a manifest with row counts. Passwords, PINs and sign-in tokens are never exported; internal plumbing (the event queue, sign-in sessions, delivery logs) is left out.
- **Safe by construction:** PostgreSQL writes each CSV itself (`COPY`) inside a transaction set to the school, so its row-level security applies on top of the `school_id` filter: another school's rows can't get in even through a mistake. The ZIP is streamed to disk, so a large school never sits in memory.
- **Who can make one:** the school itself, under **Settings → School data** in the admin panel (new permission *Download all school data*; principals have it), or VPS from the platform console (**Export**, with a reason the school sees in its audit log), or `npm run ops:export -- CODE "reason"`. It is built straight after the request and by the worker's pass every minute, the page updates itself, and the principal gets a notification when it's ready. Each export can be downloaded for 7 days, then the worker deletes the file. Every request and download is in the school's audit log (doc: "Audit log for … data exports").
- **Deletion on request,** from the platform console only, because VPS processes the data on the school's behalf and the school asks in writing: the school must be suspended first, the reason (who asked, and how) and the school code are required, and the deletion is carried out by the worker **30 days later** unless cancelled. Reactivating is blocked meanwhile; the school's page shows a red banner with the date and the schools list a "Deleting" badge. When due, every row goes through the database's cascading keys, then the school's files and exports, and the logins of people who belong to no other school. A parent or teacher who is also at another school keeps their login and that school's access. One line stays in the platform audit log: name, code, who scheduled it, why, and counts. New platform permission `platform.schools.delete` (super admins).
- **The admin panel explains the deletion steps** next to the export, so a school knows how to ask.
- **Runbook** (`docs/RUNBOOK.md`): what runs where, an Indian region, daily encrypted backups with point-in-time restore kept 35 days, monthly restore drills, restoring the whole service or one school (restore to a scratch copy, then export that school from it), the export and deletion procedures, and the **breach response process** (doc: "a breach response process"): contain within the hour, report to CERT-In within 6 hours, tell each affected school within 24 hours, help the school with its DPDP notices to families and the Data Protection Board, then fix, test and review. With a notice template.
- **Tests:** `tests/school-data.test.ts` (10 tests): one export at a time and its audit entry; the ZIP has every school table and none of the left-out ones, the row counts match the manifest, the school's people and its file; nothing of the other school (no "Zeta" text or id anywhere in the archive) and no password or token column; downloads counted and audited, and another school can't open it, even naming the right school; expiry removes the file; VPS's export with a reason. Deletion: only a suspended school, with a reason and the code; 30 days ahead; reactivation blocked; cancel; when due every school table is empty for that school, its folder is gone, its own logins are removed and the shared mother keeps her login and her other child; the one line in the platform log. A small ZIP reader in the tests checks every entry's checksum.
- **Browser-checked** (admin at 1440 px): the principal makes an export → "being made" → ready with size, tables and rows → downloads a ZIP that opens cleanly; both entries in the audit log. In the console: Export with a reason → ready → downloaded; Delete disabled while the school is active; suspend → Delete school data (confirm stays off until the code is typed) → red banner with 8 January → "Deleting" badge in the list → Reactivate refused ("Cancel the deletion first") → Cancel deletion → Reactivate. No console errors. Found and fixed on the way: a helper in a client file was called from the server; and two tests passed a future date to the worker's pass, which would have expired or deleted other schools' data in a shared database (they now move only their own row's date).

### 2026-12-09 · Cross-cutting — Past school years in the parent app
- **The doc's "the student/parent app have a session picker to view past years, read-only".** A parent can look back at any year their child was in the school: last year's class, attendance, diary, results and report cards, notices, timetable, calendar and requests, as they were.
- **Where it is:** a year chip at the top of Results, Attendance, Diary and Notices, and **More → School year**. The sheet lists this year and each past year with that year's class ("2025-26 · Read-only · Class 6-B"). It only shows when a child has more than one year.
- **While looking at a past year** an amber banner says "Viewing 2025-26 · Class 6-B · Read-only" with "Back to this year". Home becomes a year-at-a-glance: attendance for the year, each exam's result with its report card, and links to look back through the diary, notices and calendar. Every screen is seen from the year's last day (or the day the child left), so nothing after it shows and there is no "today". The diary opens on the year's last day with entries and stops at the year's edges. Nothing can be changed: no acknowledging, no "Seen", no new requests, and the server refuses them too (not just the screens).
- **The app always opens in this year** (doc: "Apps open in the current session"). The choice is a browser-session cookie for one child: switching child, "Back to this year", or opening the app again goes back to this year.
- **REST for native apps:** `GET /api/family/v1/me/children` lists each child's `years` (newest first, with `current`, `readOnly` and that year's `classLabel`). The results, attendance, diary, announcements and requests endpoints take `?session=<sessionId>` and say which year they answered for in `schoolYear`. A session the child wasn't in, or another school's, is "not found". Without `?session=` notices and requests are now this year's only, the same as the app.
- **Demo data:** last year (2025-26) is filled in for the demo family: Aarav and Ishaan in 6-B and Diya in 2-A at St Anthony's, Kabir in 4-A at Green Valley, with a year of registers, a timetable, February–March diary posts, Half-yearly and Annual results with unit tests, the calendar and a few notices. None of it sends an alert today.
- English and Hindi.
- **Tests:** `tests/years.test.ts` (10 tests): the years listed (this one first, then each past year with that year's class; a child new this year has one; an upcoming year isn't listed); a child who left mid-year is seen from the day they left; picking a year swaps in that year's class and makes the child read-only, and a year picked for another child, this year or a year the child wasn't in is ignored; REST `years`, the diary opening on last year's last entry, notices and requests per year, attendance and results from the year's end, and another school's session or an unknown one not found.
- **Browser-checked on a phone screen** as a parent of three: the year chip on Results → sheet → 2025-26 → banner, Annual and Half-yearly results with unit tests; Home's year at a glance (95.7%, 244 of 255 days) and the Annual report card downloads as a PDF; Attendance on March 2026; Diary on 27 March; Timetable for 6-B; last year's notices; the calendar on March 2026; no "New request"; "Back to this year"; switching child goes back to this year; the cookie is session-only; the banner in Hindi. No console errors. Found and fixed on the way: the diary opened on an empty last day, the attendance calendar ringed the year's last day as if it were today, and small grade rings on the year-at-a-glance were hard to read (now grade tiles).

### 2026-12-09 · Cross-cutting — Fingerprint unlock
- **The other half of the doc's "4-digit app PIN or fingerprint after the first login".** On a phone with a fingerprint (or face) sensor, the app opens with a touch. It uses WebAuthn with the phone's own sensor: the phone makes a key that only its sensor can use, and the server keeps the public key and checks a signature over a fresh challenge each time. No fingerprint ever leaves the phone.
- **Where it's offered:** right after a PIN is set ("Open the app with your fingerprint too?"), and under **More → Settings → App lock** ("Use fingerprint too" / "Turn off fingerprint"). It needs a PIN first, because the PIN is the way in when a finger doesn't read; turning the PIN off turns the fingerprint off too.
- **At the lock screen** the sensor is asked as soon as the screen opens, and a fingerprint key sits in the keypad's empty corner to ask again. Closing the prompt leaves the PIN pad as it was. An answer the server can't verify counts as a wrong try, shared with wrong PINs: the fifth signs the phone out and clears both.
- **Safety:** a challenge works once and only for two minutes; the answer must come from this site (`APP_URL`, or one of its sub-domains), name this phone's own key, and say the finger was checked. Turned on and off are audited.
- **REST for native apps:** `POST /api/{teacher|family}/v1/me/fingerprint/options` → creation options, `PUT /api/{teacher|family}/v1/me/fingerprint` (the answer) and `DELETE` to turn it off; at the lock screen `POST /api/auth/v1/fingerprint/options` and `POST /api/auth/v1/fingerprint/unlock` (→ tokens). `GET /me/pin` now also says `fingerprint`. Native apps list their origins in `WEBAUTHN_APP_ORIGINS`.
- English and Hindi.
- **Tests:** `tests/fingerprint.test.ts` (12 tests) uses a software authenticator that signs real WebAuthn answers with a P-256 key. Covered: the site check; a PIN needed first; setup options (phone's own sensor, finger checked, no attestation); an answer for another site, sent twice or sent late; unlocking a locked phone and carrying on; options naming only this phone's key; another phone's finger, a skipped finger and another site's answer refused and counted; no replays; five wrong tries across PIN and fingerprint; turning it off; another person's phone untouchable. The endpoint isolation suite covers the four new routes.
- **Browser-checked** on a phone screen with Chrome's virtual authenticator: set a PIN → "Use fingerprint" → on, with the server holding only the public key; More shows "PIN and fingerprint on"; Lock now with a finger the sensor doesn't know → still locked, PIN pad ready; the fingerprint key → back in; 16 minutes away on Marks → the sensor asked at once → back on Marks; turned off → "PIN on". No console errors. `next build` passes.
- **Test fix found on the way:** a people test failed once in a full run. Test files run in parallel against one outbox, and an event that another file's drain is already handling is skipped until it commits, so draining once could return early. The tests now use `tests/helpers/outbox.ts`, which drains and then waits for due events still in flight. Three full runs in a row passed.

### 2026-12-09 · Cross-cutting — App PIN for the parent and teacher apps
- **A 4-digit PIN opens the app day to day** (doc, Login methods: parents "4-digit app PIN or fingerprint after the first login", teachers "App PIN or fingerprint"). The OTP (or a teacher's password) signs a phone in once; after that the PIN opens it. Fingerprint is the next step.
- **Offered right after sign-in:** a phone with no PIN gets "Set a 4-digit PIN", entered twice. Runs like 1234 and repeats like 1111 are refused with the reason. "Not now" isn't asked again on that phone; **More → Settings → App lock** always has it: set, change, lock now, turn off.
- **The server enforces the lock, not the screen.** A phone with a PIN locks after 15 minutes away. That is the access token's life, so a phone that has been away always comes back through a token refresh, and the refresh is refused (`423 PIN_REQUIRED`) until the PIN is entered. The browser goes to the lock screen and returns to the page the person was on. Using the app keeps it open: each phone's last use is noted at most once a minute, and a locked phone is never reopened by a stray request. A tab that was hidden for 15 minutes reloads into the lock screen when it comes back.
- **Wrong PINs:** the lock screen says how many tries are left. After five, the phone is signed out and its PIN cleared, so a lost phone can't be guessed open. "Forgot PIN?" does the same at once, and an OTP signs back in.
- **One PIN per phone:** it is stored as a bcrypt hash bound to the phone's device id, so it opens that phone only. A parent can use different PINs on two phones. "Sign out of all devices" retires every phone and its PIN. Set, changed, turned off, forgotten and locked-out are all audited.
- English and Hindi, in the school's colour, large keys, and typing works on a keyboard too.
- **REST:** `GET/PUT/DELETE /api/{teacher|family}/v1/me/pin`, `POST /api/{teacher|family}/v1/me/pin/lock`, `POST /api/auth/v1/pin/unlock` (`{ refreshToken, surface, pin }` → tokens, `triesLeft` on a wrong PIN), `POST /api/auth/v1/pin/forgot`. A native app that gets `423 PIN_REQUIRED` from refresh shows its own PIN pad.
- **Tests:** `tests/app-pin.test.ts` (11 tests): PIN rules; locking only after 15 minutes away and only with a PIN; the offer and "Not now"; REST set, read and turn off; the admin panel, no token and another person's phone refused; a phone in use carrying on; "Lock now"; five wrong PINs; "Forgot PIN?"; a PIN that opens its own phone only. The endpoint isolation suite covers the four new routes and checks a School A login can only ever touch its own phone.
- **Browser-checked on a phone screen:** teacher sign-in → offer → weak PIN refused → mismatch → PIN set; More → App lock → Lock now → wrong PIN ("4 tries left") → right PIN; 16 minutes away on Marks → lock screen → back on Marks; the lock screen in Hindi; "Forgot PIN?" → sign-in page with the PIN cleared; a parent's "Not now". No console errors. Found and fixed on the way: "Lock now" went home instead of to the lock screen (a server action's redirect renders in the same request, past the proxy's check), and the teacher's settings rows sat under "Contact" (they now have their own Settings section, as in the parent app).

### 2026-12-09 · Cross-cutting — First-launch tour and help clips
- **A three-screen tour on first launch** (doc, ease-of-use guidelines: "A three-screen tour on first launch and a short help clip on each main screen"). Each screen is a small animated picture of the real app, with one plain line under it:
  - **Teacher:** your day (lessons left, the register, only the work that needs you); attendance in under a minute (everyone present, tap the absentee, submit; works offline); homework and marks.
  - **Parent**, following the doc's "Per user" table: the Today card for the selected child; the child bar (brothers and sisters, drawn with the family's own children's names), or the bottom tabs when there is one child; leave in three taps.
  - Swipe, the arrow keys or the dots move between screens; Skip is always there until the last one. A parent sees it after the privacy notice, never on top of it.
- **It shows once per person and per app:** `users.tours_seen` replaces the unused `tour_completed_at` (migration `0008_first_launch_tour`). A teacher who is also a parent gets each app's tour once, on any phone. "Take the tour" under More replays it.
- **A help clip on every main screen:** the "?" beside the title on Home, Diary, Results, Requests, Attendance, Notices and Timetable (parent), and on Home, My classes, Timetable, Requests, Attendance (and the register itself), Diary, Marks and Notices (teacher). Each clip plays three steps on its own, about four seconds each, like a story: progress bars, a picture of the thing to tap, one line about it. Tap the sides to go back or ahead; pause; watch again. With reduced motion it waits for a tap instead. The steps say only what the screen really does (the tap order absent, late, leave; AB and EX in marks; the evening digest).
- **English and Hindi** for every tour screen and clip, in the plain words the apps already use; the help title is worded so it reads right for every screen name in Hindi.
- **REST:** `GET/POST /api/{teacher|family}/v1/me/tour` (`{ app, seen }`); `/config` carries `tour: { seen }` for the teacher and parent apps, so native apps know when to show it.
- **Fix found while checking — school colours in sheets and buttons:** `--primary` was worked out once on `:root`, so a school's colour reached gradients but not primary buttons, the selected child chip, or anything in a dialog or sheet (those are drawn outside the themed part of the page). `brandStyle` now sets primary and ring too, and the mobile and admin shells add the school's colour on `:root` (a checked hex value only). Green Valley's parent screens, tour and clips are now green, and St Anthony's buttons are its own blue.
- **Tests:** `tests/tour.test.ts` (10 tests): remembered per app for a teacher who is also a parent, finishing twice keeps one entry, the wrong app's token and the admin surface are refused, config, every main screen has a three-step clip in both languages with a picture for each step, the clips say the same as the screens, and the colour sheet refuses anything but a hex colour. The endpoint isolation suite covers the new route.
- Browser-checked on a phone screen: the teacher tour (then not again after a reload), the two-child parent tour with the children's names, a one-child parent going through the privacy notice and then the tour with the tabs screen, a clip playing, pausing and ending, a help button on every main screen, the replay from More, and the tour and a clip in Hindi. No console errors. Found and fixed on the way: the home "?" sat under the hero text and couldn't be tapped, and the tour's tap marker hid the result it had just tapped.

### 2026-12-09 · Cross-cutting — Hindi for the teacher app
- **The teacher app now reads in Hindi too**, with the same switch at the top of More (doc, UX rules: "English and Hindi from day one, switchable on the profile screen"). Every teacher screen is translated:
  - Home (Today cards), More, my classes, a class and a student, the timetable, attendance (the list, the register with its confirm sheet and its saved or waiting-for-network states, the month heatmap) and the offline banner.
  - The diary (list, post, edit), marks (list, a sheet, new and edit test), parent requests (list, a request, and the approve, reject and answer panel with its quick replies), notices (from school, sent by me, the composer, a sent notice with its read counts), the calendar, notifications and their settings, and the profile with the change-mobile dialog.
- **Notes the server explains now carry a code as well as English:** an attendance register's lock ("You can correct it until midnight") and a marks sheet's ("Submitted. Waiting to be published.") each come with a code, so the app says them in the teacher's language. The REST API still sends the English text, unchanged.
- **Request summaries follow the reader's language** in both apps ("10–11 दिस॰ (2 दिन) · Family function"), built from the request's details; the stored English line is still what the admin panel and the API show.
- Shared components that the admin panel also uses (the register, marks sheet, test form, composer, request panel, dialogs) read the language from the app's provider; the admin panel has none, so it stays English. It was browser-checked to have no Hindi on its attendance, requests, notices and tests pages.
- **Tests:** `tests/i18n.test.ts` now has 9 tests. They add every attendance lock code, matching the API's English word for word, and every marks lock code in both languages. The Devanagari check caught two strings that had been left without Hindi.
- Browser-checked in Hindi on a phone screen: switched from More, walked all 25 teacher screens, then marked a class register with one absence through the confirm sheet to "उपस्थिति जमा हो गई" and back to review. No console errors. Only data stays in English: names, subjects, designations and what people wrote.

### 2026-12-09 · Cross-cutting — Hindi for the parent app
- **English and हिन्दी, switchable on the profile screen** (doc, UX rules: "English and Hindi from day one, switchable on the profile screen"; app layout: `i18n/ English, Hindi`):
  - `src/lib/i18n/en.ts` holds every word of the apps; `hi.ts` must have the same shape, so TypeScript refuses a half-translated screen. Strings that take a value are small functions (`inSchool(name)`), so word order is right in both languages.
  - The language is the user's own setting (`users.preferred_language`, the same one alerts and SMS already used), not part of the URL. One switch at the top of More changes the app, the alerts and the SMS; it also sits in Notification settings.
  - Dates and times follow the language ("गुरुवार, 10 दिसंबर", "5 मिनट पहले"), with Latin digits.
  - What people typed stays as they wrote it: names, subjects, notices, diary entries, event titles. The school's default request types ("Leave application" and so on) show in Hindi until the school renames them.
  - Plain school words, as the doc asks: गृहकार्य, छुट्टी, परिणाम, सूचना.
- **Every parent screen is translated:** Home, attendance, diary, results and exam results, notices, requests (list, the raise form with its quick-pick chips, the request and its thread), calendar, timetable, the child's profile, More, notifications and their settings, and the privacy notice. The admin panel stays in English.
- **How:** server pages get `t` from the family context; shared components take an optional `t` (English by default, so admin screens are unchanged); client components use `useT()` from a provider in the mobile shell.
- **Tests:** `tests/i18n.test.ts` (7 tests): the same keys in both languages, every Hindi string actually in Devanagari, nothing empty, values placed in the sentence, dates in Hindi, and the default request types.
- Browser-checked in Hindi on a phone screen: switched from More, walked all twelve parent screens, and applied for a day's leave from the quick-pick chips through to the request page. No console errors. The admin panel was checked to still read in English.

### 2026-12-09 · Cross-cutting — Privacy notice on a parent's first login (DPDP)
- **The notice** (doc, Security & privacy: "a privacy notice on a parent's first login"), in English and Hindi:
  - who is responsible (the school, under the DPDP Act 2023; the software provider acts on its instructions), what is kept, and why;
  - what never happens (no ads, no marketing trackers, never sold, no parent sees another's number, no school sees another's data);
  - who can see it (own children; teachers only their classes), where it is kept (India, encrypted backups, links that expire), and how long;
  - the parent's rights (a copy, a correction through Requests, withdrawing consent, erasure, being told of a breach), with each school office's phone and email.
- **First login:** every family screen sends a parent who hasn't read the current version to `/family/privacy`. The check sits in `getFamilyContext` (close to the data, as the Next.js docs advise, not in a layout). "I understand" records the version and time on the user, and writes a `privacy.acknowledged` audit entry for each school the parent can see. "Not now, sign out" is offered too.
- **Versioned:** raising `PRIVACY_NOTICE_VERSION` shows every parent the new notice once more. An old version is refused.
- **Scoped like everything else:** the common app's notice names all of a parent's schools; a school's own app names only that school, and only that school's audit log hears about it.
- **Afterwards** it stays under More → Privacy notice, read-only, with the date it was read.
- **REST:** `GET /api/family/v1/me/privacy` (the notice in `?lang`, Accept-Language or the parent's language, plus whether this version was read) and `POST { version }`. `/config` for the family surface now carries `privacyNotice: { version, acknowledged }`, so apps know to show it.
- **Tests:** `tests/privacy.test.ts` (9 tests): content in both languages, config before and after, both schools in the common app and one in the branded app, language choice, an old version refused with nothing written, the token check, and the audit entries per school. The route is in the isolation suite too.
- Browser-checked on a phone screen: login lands on the notice, any deep link does too, the Hindi switch, "I understand" goes on to Home, and More reopens it read-only. No console errors.

### 2026-12-09 · Cross-cutting — Cursor pagination and API conventions
- **Cursor and limit** (doc: "Every list is paginated with cursor and limit"):
  - `GET /api/{surface}/v1/me/notifications` (50 a page, at most 100), family `…/announcements` and `…/requests` (25 a page), and teacher `/requests` (open oldest first, closed newest first) take `?cursor=&limit=` and answer with `nextCursor` (null on the last page). The field is new and optional, so v1 apps keep working.
  - Keyset paging: the cursor is the last item's time and id, so a new alert never shifts the next page. A bad cursor answers `VALIDATION_FAILED`; the limit is clamped.
  - Bounded summaries aren't paged: the teacher's work list (`/assessments`, the last 120 days grouped by what to do), `/me/today`, a month of attendance, a day of diary, results, and the children in the token.
- **Bug found by the new tests:** PostgreSQL keeps microseconds and a JS date keeps milliseconds, so a cursor landed just before its own row and the row came back on the next page. Queries now compare and sort on the time truncated to milliseconds, with the id breaking ties.
- **`tests/api-conventions.test.ts`** (8 tests): walking every page with no repeats and in order, keyset stability when an alert arrives mid-walk, limit clamping, bad cursors, one error shape (`{ error: { code, message } }`) for no token, a wrong surface's token and a refused child, and `X-API-Version` on answers.
- **Shared test setup:** the two-school world moved to `tests/helpers/two-schools.ts`, used by the isolation and conventions suites.
- **CI** now runs on pull requests and the main branch (it ran twice for every push to a pull request's branch).
- CI on GitHub passed: setup, migrate, seed, type check, lint, all tests and the build.

### 2026-12-09 · Cross-cutting — Endpoint isolation tests and CI (the doc's Phase-0 gate)
- **Checked the whole document against the build** and listed what was still missing in "Pending" below. Modules 1–10 match the document; the gaps are cross-cutting.
- **`tests/api-isolation.test.ts`** (18 tests): two identical schools, each with a principal, a teacher, a parent, a child, a class test, an exam, a diary post, a notice, a request and an alert. School B's names all contain "Zeta".
  - Every REST endpoint is called with School A's logins: with School A's ids it must work, and with School B's ids it must answer 403 or 404 with nothing of School B's in the reply.
  - Writes are checked in the database too: no comment, acknowledgement, diary "seen", mark or attendance row lands in School B.
  - Login scope: School A's branded app never puts the shared parent's School B child in the token (the common app has both), refresh keeps the scope, logout revokes it, and a number with no child in School A gets the document's "not registered" message.
  - Signed file links can't be re-pointed at another school's file, and the public logo route serves only the school's own folder.
  - A coverage test lists every `route.ts` under `src/app/api`, so a new endpoint fails CI until it is added to the suite.
  - Checked that the suite catches a real leak: with the parent-scope check removed from `withStudentApi`, two tests fail.
- **CI** (`.github/workflows/ci.yml`): on every push and pull request, PostgreSQL 16 → setup → migrate (with RLS) → seed → type check → lint → all tests → production build.

### 2026-12-09 · Module 10 — Announcements, parent requests & notification centre
- **Tables** (migration `0006_communication`, RLS on all of them):
  - `announcements`: title, message, one photo or PDF, urgent, asks for acknowledgement, scheduled time, status (scheduled, sent, withdrawn).
  - `announcement_audiences`: the classes, sections or students a notice is for.
  - `announcement_reads`: one row per person a notice reached, with when they read and acknowledged it. Rows are written when the notice is sent, so the audience is fixed at that moment.
  - `request_types`: each school's types, with routing (class teacher or office) and an on/off switch.
  - `requests` and `request_comments`: the request with its form answers and status, and its thread of replies and status changes.
  - `notification_preferences` (language and muted categories) and `notification_deliveries` (every push and SMS, with its result).
- **Announcements** (`src/server/modules/announcements/`):
  - Audiences: everyone, all parents, all staff, whole classes, sections, or chosen students. `announcements.send_school` reaches anyone; `announcements.send_own` reaches only the sections a teacher teaches.
  - Notices can be sent now or scheduled up to 60 days ahead (a job sends them on time). Before a notice goes out, everything can change. Afterwards only the title, message and attachment can, and nobody is alerted again.
  - The sender or the office can withdraw a notice, which takes it off parents' lists. A scheduled notice is simply cancelled.
  - `AnnouncementPublished` alerts each parent once per child and each staff member once. Urgent notices go past mutes and also go by SMS when `announcements.smsForUrgent` is on.
  - The sender sees how many opened and acknowledged it, parents and staff separately, and the children whose parents haven't acknowledged yet, grouped by class.
- **Parent requests** (`src/server/modules/requests/`):
  - Each school starts with the document's five types. Leave, meeting and query go to the class teacher; certificate and profile correction go to the office. The office (anyone holding `requests.act` school-wide) can rename and re-route types, add new ones as plain question forms, and switch them off. Types are switched off, never deleted, so old requests keep their type.
  - Forms by kind:
    - Leave: dates up to 7 days back and 90 ahead, at most 31 days, a reason, and no overlap with another open or approved leave.
    - Profile correction: chosen fields, with the current value shown and the new one checked the way the student form checks it.
    - Certificate: type and purpose.
    - Meeting: topic, preferred day and time.
    - Query: free text.
    - Any form can carry an optional photo or PDF.
  - Status flow: Submitted → In review → Approved / Rejected / Resolved, or Withdrawn by the parent. A reply from the school moves a new request to In review, a rejection needs a reason, and both parents are alerted at every change.
  - Approving a leave raises `LeaveApproved`, and attendance writes Leave (an Absent mark already taken becomes Leave). Approving a correction raises `ProfileCorrectionApproved`; the profile is updated and audited under the person who approved it. The handler can adjust the new value before approving.
  - A class with no class teacher sends its requests to the office. Handlers get one reminder when a request waits longer than `requests.reminderAfterHours` (48 by default).
- **Notification centre:**
  - `notify()` is the one way out. It always writes the inbox, pushes unless the person muted that category, and sends SMS when asked. Each person gets the wording in their language: alerts carry English and Hindi text in code. Absence alerts and their corrections, date sheets and results now have Hindi too.
  - A delivery job sends queued push and SMS through the provider adapters and logs each result. Someone with no device that can take a push is marked "skipped"; the inbox still has the alert.
  - Notification settings (teacher and family; the admin keeps an inbox): language of alerts (English or हिन्दी) and a switch per category. Absence alerts and urgent notices always come through.
- **Admin:**
  - `/admin/announcements`: stats (sent in the last 30 days, read rate, waiting to go out, acknowledgements due), Sent / Scheduled / Withdrawn tabs, and "Only mine".
  - `/admin/announcements/new` and `/[id]/edit`: the composer. Three steps (who, what, how), a sticky summary bar, and a live preview of the notice and the phone alert. Urgent, whole-school and all-parents sends ask for confirmation.
  - `/admin/announcements/[id]`: read and acknowledgement meters, the children still to acknowledge, and the notice as people see it.
  - `/admin/requests`: Open / Closed / All, kind chips, "For the office", search by child, and stats for open, new, waiting past the limit and leave.
  - `/admin/requests/[id]`: details, conversation, the decision panel with quick notes, and the student and parent with a call link.
  - `/admin/requests/types`: the type editor.
  - The dashboard gained a Parent requests card (oldest open first) and an Announcements card (how the latest notice is landing).
- **Teacher app:**
  - Home shows new notices from school and requests from parents. Requests count toward "all caught up", and quick actions now follow modules and permissions.
  - The Requests tab has a badge and To do / Done lists. A request page offers approve, reject or answer with quick notes, a reply box, a call link and "Mark in review".
  - Notices has "From school" and "Sent by me" tabs, plus the composer on the phone: My classes or chosen students, with a preview sheet.
  - Notification settings, reached from the gear on Notifications or from More.
- **Parent app:**
  - Notices: "Please acknowledge" first, then everything. Opening a notice marks it read, and the Acknowledge button records the tap.
  - Requests: a big "Apply for leave" button and tiles for the other types. A leave takes Today / Tomorrow / More days chips and reason chips. Each request shows Sent → Seen → Answered steps, the thread, a reply box and Withdraw.
  - Home's "New notices" card uses real data. More gained Notices, Requests and Notification settings.
- **REST** (for native apps):
  - Family: `GET/POST /api/family/v1/students/{id}/requests` (POST is idempotent), `GET …/requests/{requestId}`, `POST …/requests/{requestId}/comments`, `GET …/announcements`, and `POST …/announcements/{announcementId}/read` (with `acknowledge`).
  - Teacher: `GET /api/teacher/v1/requests` and `POST …/{id}/decision`.
  - Every app: `GET/POST /api/{surface}/v1/me/notifications` (inbox, unread count, mark read).
- **Cleanup:**
  - The teacher and family "coming soon" stubs are gone; every tab now has a real screen.
  - The teacher home's quick action pointed at `/teacher/tests`; it now opens `/teacher/marks`.
  - Photo shrinking moved to `src/lib/shrink-image.ts`, shared by the diary, notices and requests.
- **Demo data:**
  - Six notices: winter uniform, a staff meeting, Annual Day (asks for acknowledgement), Neha's Maths test for 7-B, an urgent fog notice and a scheduled Class 10 pre-board notice. Read and acknowledgement rates look real. Anita has Annual Day and the fog notice unread; Neha has the staff meeting unread.
  - Seven requests, one in each state: Aarav's approved leave and his open blood-group correction, Ishaan's leave for tomorrow, a meeting in review with replies, a certificate for the office, a resolved query and a rejected leave.
  - The seed back-dates each row and its alerts, so timelines read naturally. Older alerts are marked read, and queued pushes are marked skipped so a reset doesn't print thousands of fake pushes.
- **Tests:** `tests/communication.test.ts` has 18 tests covering:
  - Audiences, teacher limits, scheduling and cancelling, reading and acknowledging, edit and withdraw rights, and urgent SMS with languages.
  - The default types and routing, and "one day, end to end" steps 3–4 (leave for today and tomorrow → Absent becomes Leave).
  - Leave checks, profile correction with audit, the status flow and thread, no class teacher → office, reminders, and the type editor.
  - Notification settings, REST for both apps, and tenancy.
  - The reminder test now takes its clock from the request's own timestamp, so it passes at any time of day.
- Verified in the browser:
  - Office: dashboard cards, announcements list, composer, detail and edit; requests list, a profile correction and the types editor. Sending a section notice worked.
  - Neha: home cards, requests (approving Ishaan's leave updated attendance), notices with both tabs, the phone composer and settings.
  - Anita: home, notices (acknowledging Annual Day worked), requests, raising a general query, the approved leave, the open correction, settings and More.

### 2026-12-09 · Module 9 — Tests, exams, marks & report cards
- **Tables** (migration `0005_assessments`, RLS on all five):
  - `exams`: term name, weight and status (draft, date sheet out, results out).
  - `exam_papers`: one row per class and subject in an exam's date sheet, with date, time, out of, pass marks and syllabus.
  - `assessments`: one marks sheet per section, either a class test or an exam paper. The sheet carries the status (open, submitted, checked, published), so a class's marks move together.
  - `marks`: one row per student and sheet, holding a value or AB / EX, and who entered it.
  - `grading_scales`: one scale per school.
- **Service** (`src/server/modules/assessments/`):
  - **Class tests**: a subject teacher sets a test for their own subject; a class teacher can set one in any subject of their class. A test can be planned ahead or recorded up to 60 days after it was held. `TestScheduled` puts it on the class calendar, moving a test moves it there, and deleting it takes it off (`TestCancelled`).
  - **Exams**: name, classes covered and weight. The date sheet builder keeps dates inside the session, refuses two papers for one class at the same time, and checks times and pass marks. Lowering a paper's maximum below a mark already given is refused. Publishing raises `DateSheetPublished`: every paper goes on the calendar, and parents get one message per child listing the papers. Edits after that move the papers on the calendar without messaging anyone again.
  - **Marks entry**: marks open on the paper's or test's date. Values over the maximum are refused, up to two decimal places are allowed (such as 17.5), AB counts as 0 and EX is left out. Students not in the class are refused. A sheet can be submitted only when every student has a mark, and the message names who is missing.
  - **Checking** (setting `marks.verifyStep`): the class teacher, or whoever holds `marks.verify`, checks a sheet or sends it back with a note.
  - **Publishing**: test results go out from the subject teacher or the office (setting `marks.testResultsPublishedBy`). An exam publishes class by class, and only once every paper of the class is ready. `ResultsPublished` tells each family the child's own mark.
  - **After publishing**: a change needs `marks.edit_published` and a reason, is audited with before and after, and only the families whose marks changed are told.
  - **Grading scale**: starts from the report card format's scale (CBSE 8-point), and can be edited or reset.
  - **Report card PDF** (`pdf-lib`): school header, student details, one column per exam so far with weights, total and grade, a weighted overall result, attendance using the attendance module's rule, and signature lines. Each report card adds the session's earlier exams by their weights.
- **Admin:**
  - `/admin/exams`: exam cards with status and progress.
  - Exam pages with three tabs:
    - **Date sheet**: per-class editor with quick fill (one paper every N days, skipping Sundays), copy to other classes, and a "still to do" banner before publishing.
    - **Marks progress**: a class × subject grid (entered, submitted, overdue) and the publish panel (Ready / Waiting / Published).
    - **Results**: averages by class and subject, pass rates, top three per class, grade spread, and a marksheet export to Excel.
  - `/admin/tests`: every class test with status and a class filter; the office can add, edit or delete tests.
  - `/admin/marks`: a "Waiting for you" list, overdue marks and exam status.
  - `/admin/marks/grading`: grading scale editor.
  - `/admin/marks/reportcards`: per-class report card PDFs, opening on the first class with results.
- **Teacher app:**
  - Home shows a Marks card (sheets to enter or check).
  - `/teacher/marks`: To check, To enter, Coming up, and Submitted (the latest 8, with "Show all").
  - `/teacher/marks/new`: new test form with name and "out of" chips.
  - The marks sheet has big tap targets, AB / EX buttons, Enter to move to the next student, autosave, an offline draft that is sent when the network is back, and a submit bar above the tabs.
  - A student's profile lists their report cards.
- **Parent app:**
  - `/family/results`: latest exam with a score ring, the date sheet, tests coming up, class tests with the class average marked on each bar, and exams with report card downloads.
  - `/family/results/exam/[id]`: every subject, with grades and class averages.
  - Home shows "New results" for 14 days.
- **REST** (for native apps):
  - Admin: `POST /api/admin/v1/exams/{id}/results/publish` (idempotent; office only).
  - Teacher: `GET /api/teacher/v1/assessments`, `GET …/{id}`, `PUT …/{id}/marks` (idempotent), `POST …/{id}/submit`.
  - Family: `GET /api/family/v1/students/{id}/results` and `GET …/reportcards/{examId}` (PDF).
  - `api()` now passes a file response through with the version header.
- **Demo data** (St. Anthony's, classes 3–8):
  - Periodic Test 1 is fully published.
  - Half-yearly is published for every class except 8-B, whose Science marks are still being entered.
  - Annual is a draft with Class 7's date sheet started.
  - 37 class tests: Maths unit tests across 6-A to 8-B, plus English, Science, EVS and Maths in 7-B and 3-A, and a few still to enter, submitted or coming up.
  - The seed now runs the outbox at the end, so calendars and notifications are filled in.
- **Tests:** `tests/assessments.test.ts` has 22 tests covering:
  - The grading scale.
  - Class tests: calendar, marks entry rules, teacher publishing, and the check step with send back.
  - The half-yearly acceptance run, step by step: date sheet → calendar and parents → marks open on the paper date → entry and submit → class-by-class publish → parent's report card → audited correction → analysis → cumulative report card.
  - Tenancy.
  - REST: the teacher sheet flow with safe retries, the admin publish endpoint (office only, idempotent), and the parent's results and PDF (own child only).
- **Fixes found while testing:**
  - Report card attendance now counts days the same way as the attendance module (leave days were being dropped from the total).
  - A teacher holding report card access for a class could see sheets before they were published; they now see only published sheets.
- Verified in the browser:
  - Office: date sheet editor, marks progress, results analysis, the Excel export and report cards.
  - Neha: marks list, a sheet in progress and the new test form.
  - Anita: Aarav's results, the Half-yearly detail and the report card PDF.

### 2026-12-09 · Module 8 — Timetable & diary
- **Tables** (migration `0004_timetable_diary`, RLS on all seven):
  - `bell_schedules` and `bell_periods`: named schedules per session (for example a senior and a junior wing), each with its school days and an ordered list of periods and breaks.
  - `timetable_slots`: one row per section, day and period, with a subject, a teacher, or an activity label ("Games", "Library").
  - `diary_entries`, `diary_attachments`, `diary_seen` and `diary_digests`.
- **Bell schedules** (`src/server/modules/timetable/`):
  - The first schedule is the main one and covers every class not listed elsewhere. Another schedule lists its classes, and picking a class moves it off any other schedule.
  - Rows must be in time order without overlaps, with at least one period. Periods are numbered and breaks are not.
  - Removing a day or a period clears the lessons that no longer fit, and the office is told how many.
  - The main schedule can't be deleted.
- **Timetable**:
  - Clash check (the acceptance rule): a teacher who is already in another class at an overlapping time is refused with a message that names the class, subject, period and time. For example: "Neha Sharma already teaches Class 7-A (Mathematics) in period 1 on Tuesday, 8:10 AM–8:50 AM. Pick another teacher or period."
  - Clashes are compared by clock time, so they also work between wings with different bells. A per-teacher lock stops two offices booking the same teacher at once.
  - Subjects must belong to the class, the day must be a school day for its schedule, and the period must exist. Every change is audited.
  - "Copy this day to…" skips any lesson whose teacher is busy elsewhere and lists what was skipped ("Wed P2: teacher busy in 7-A"). "Clear day" is also there.
  - Rollover copies the bell schedules and, as a draft, every class's timetable (subjects matched by name) into next year.
- **Diary** (`src/server/modules/diary/`):
  - Homework, classwork or a note, with up to five photos or PDFs. Files are private and shown through signed links, and photos are shrunk on the phone before upload.
  - Subject teachers post only for their own subjects. A general note (no subject) is for the class teacher only.
  - Dates can be up to 7 days back or 14 days ahead. A due date applies only to homework and can't be before the day it's set.
  - Teachers edit or delete only their own posts. The office (`diary.monitor`) can remove any post. Deletes are soft and everything is audited.
  - Parents can tap "Seen" once per child (setting `diary.seenAcknowledgement`), and teachers see "Seen by 12 of 34".
  - **Daily digest**: at the school's time (`diary.digestTime`, 6 pm), each parent gets one notification per child summarising the day ("1 homework, 1 note · Mathematics"). The first job run after that time claims the day, so it is never sent twice.
  - Anything posted for a day whose digest has already gone out is sent to that class's parents straight away.
- **Teacher app:**
  - Home shows "N lessons left today" with Now and Next, and a "Diary to post" card that lists lessons already taught with nothing in the diary yet.
  - `/teacher/timetable`: My lessons, or for class teachers their class's week. Day chips, the current period highlighted, free periods and breaks, and a holiday banner.
  - `/teacher/diary`: "Still to post today" chips, class filters, and your posts grouped by day.
  - `/teacher/diary/new` and `/teacher/diary/[id]`:
    - Class and subject chips, a type switch, date chips, and due-date chips ("Next day", "In 2 days", "In a week").
    - Camera or file attachments with thumbnails.
    - A fixed post bar above the tabs.
- **Parent app:**
  - Home shows "Today's periods" (double periods shown as "×2") and a diary card with "N homework due today".
  - `/family/diary`: a week strip with dots on days that have entries, entries grouped by subject, "Due today", and a "Mark as seen" button.
  - `/family/timetable`: the class week with the current period highlighted.
- **Admin:**
  - `/admin/timetable`: completion per class, grouped by wing ("Complete", "N empty", "Not started").
  - `/admin/timetable/[sectionId]`: the day × period grid. Click a cell to choose a subject or activity and a teacher; busy teachers are shown as "busy in 7-A" and can't be picked. Also a subject balance (lessons per week) and per-day menus.
  - `/admin/timetable/bells`: the bell schedule editor, with add period or break, school days, classes for each wing, warnings before lessons are removed, and undo.
  - `/admin/timetable/teachers`: lessons a week per teacher, and each teacher's week.
  - `/admin/diary`: a day monitor across every class, showing what was posted and by whom, classes with nothing posted, and Remove.
- **REST** (for native apps):
  - `GET /api/teacher/v1/me/today`: today's periods in time order, and what is still pending (registers not taken, diary gaps).
  - `GET /api/family/v1/students/{id}/diary?date=`: the day's entries and homework due that day.
  - `POST /api/family/v1/students/{id}/diary/seen`
- **Demo data**:
  - St. Anthony's has a senior wing (8 periods) and a junior wing (6 periods); Green Valley has one 8-period school day.
  - Clash-free timetables for every class except 10-B, which is left empty to try the grid.
  - Diary entries with "Seen" marks: 12 school days at St. Anthony's, 8 at Green Valley. Today's Maths in 7-B is left for Neha to post.
- **Tests:** `tests/timetable-diary.test.ts` has 21 tests covering:
  - Bell schedule checks, the main schedule and wings, and pruning lessons when bells shrink.
  - The acceptance clash with its exact message, clashes across wings by clock time, wrong subject, day or period, and copying a day around a busy teacher.
  - Teacher and class weeks.
  - Diary permissions (subject vs class teacher), the date window and due dates, attachments, edit and delete rules, and office removal.
  - "Seen", the digest at 6 pm sent once, and the immediate notice for a late post.
  - The teacher's pending list (only lessons already taught), the three REST endpoints (including a forged family token), rollover copiers and RLS.
- **Fix found by the tests**: `diary_digests` now cascades when a school is deleted.
- Verified in the browser:
  - The office placed Neha in a second class in the same period and got the clash message in the cell dialog.
  - Neha posted homework with a photo from the phone screen. The parent saw it under the date, with the photo and "Due today", and marked it seen.

### 2026-12-08 · Module 7 — Academic calendar & attendance
- **Tables** (migration `0003_calendar_attendance`, RLS on all three):
  - `calendar_events`: holidays, events, PTMs, exams and tests. Each item is for the whole school or chosen sections, with optional times, and records where it came from (typed by the office, or placed by Tests / Exams).
  - `attendance_days`: one row per section per day, with counts, who took it and who changed it.
  - `attendance_records`: one row per student per day (P / A / L / LV), with `alertedAt` so a parent is told only once.
- **Calendar** (shared core, `src/server/core/calendar/`):
  - Working days come from the weekly off (new setting `calendar.weeklyOff`: Sundays; Sundays + 2nd & 4th Saturdays; Saturdays & Sundays), holidays (whole school or some classes) and the session dates.
  - Add, edit or delete holidays, events and PTMs. Each change is audited and can optionally notify parents and staff.
  - `HolidayAdded` is raised for a new or widened holiday.
  - Class tests are placed on the calendar by `TestScheduled` and are read-only there.
- **Attendance service** (`src/server/modules/attendance/`):
  - The register opens with everyone **Present**; approved leave pre-fills **Leave**.
  - Only the class teacher (`attendance.mark`) or people with `attendance.edit_past` can save.
  - Holidays, weekly offs, future days and closed sessions are blocked.
  - Teachers can correct until midnight (or never, per `attendance.teacherCanEditUntil`). Yesterday's register can still be sent late, for phones that were offline. Older days belong to the office.
  - Every change after the first save is audited with names ("Riya absent → present"). A per-section-day lock stops two phones overlapping.
  - **Absence alerts** go to every linked parent the same day, at most once per child. If the teacher corrects a mistake that day, the family gets a "Correction: … is in school today" notice.
  - `LeaveApproved` turns that day's Absent into Leave and pre-fills the following days.
  - Percent = (present + late) ÷ days marked. Holidays added later and days never taken are left out.
  - Reports: the office's day view, a class's month register, a child's month, below-threshold students (new setting `attendance.defaulterBelow`, 75%).
  - Idempotency keys (`once()`): a retried submission gets the first answer back.
- **Teacher app:**
  - Home has an "Attendance" card (Mark now / taken with counts / holiday) and "Coming up" from the calendar.
  - `/teacher/attendance` lists the classes you mark, plus other classes you teach (view only).
  - **Marking screen**:
    - Tap a name to cycle Present → Absent → Late → Leave; the counters double as filters; "All present" and "Undo".
    - The submit bar sits above the tabs, and a confirm sheet names the absent children ("Parents of 2 absent students will get a notification now").
    - After saving, a success screen shows counts and how many parents were told.
  - **Offline**:
    - The draft is kept on the phone.
    - A submit with no network is queued with its key and sent automatically when the phone is back online ("Saved on this phone").
    - A pill shows registers still waiting.
  - Month view: a heat-map of the month (tap a day to open its register) and each student's month and year %.
  - Calendar: month grid with dots and a list of the month's items.
- **Parent app:**
  - Home has a "Today" card (in school / absent / late / on leave / holiday / not marked yet) and "Coming up".
  - `/family/attendance`: the year's % with counts and a warning below the school's requirement; the month calendar coloured by status; a list of days away or late.
  - `/family/calendar`: what the child's class sees.
- **Admin:**
  - Dashboard tiles: "Attendance today" (% in school, absent / late / leave, registers taken) and "Coming up".
  - `/admin/calendar`:
    - Month grid with coloured chips; click a day to add, click an item to edit.
    - Year list, type filters, and stat cards (school days, holidays, events, weekly off).
    - The add/edit dialog has a whole-school or per-class audience picker and a "Let parents and staff know now" switch.
  - `/admin/attendance`: date picker, stat tiles, every section's register status and counts, and a "Not taken" filter.
  - `/admin/attendance/[sectionId]`: the office's register with P/A/L/LV buttons per student; a reason is required for past days.
  - `/admin/reports/attendance`:
    - Monthly register: students × days, a daily "in school" row, links to each day, and an Excel export.
    - Below threshold: by class, with an Excel export.
    - Both exports are audited.
  - The student profile's "Attendance this year" card shows %, counts and the month.
  - Settings group renamed "Calendar & attendance".
- **REST** (for native apps):
  - `GET` / `PUT /api/teacher/v1/sections/{id}/attendance/{date}`, using an `Idempotency-Key` header.
  - `GET /api/family/v1/students/{id}/attendance?month=`
  - New helpers `withTeacherApi` and `withStudentApi`: the token's school or child scope is checked again against live memberships and links.
- **Demo data**:
  - The 2026-27 calendar for both schools (Diwali break, Sports Day, mid-year PTM, a 7-A/7-B field trip, winter break…).
  - Five weeks of registers at St. Anthony's and two at Green Valley, with a few chronic absentees.
  - Today is taken in most classes and left open in 7-B, so Neha can mark it.
- **Tests:** `tests/attendance.test.ts` has 21 tests covering:
  - Weekly offs; holidays (including holidays for some classes only).
  - The "one day, end to end" steps 1–2; a same-day correction; the "never" setting; blocked days; late and past edits.
  - Idempotent retries; roster checks; `LeaveApproved`; reports with a holiday declared later; a leaver dropping off; RLS.
  - The REST endpoints, including a forged family token.
- Verified in the browser:
  - Neha marked 7-B offline; it was sent on reconnect and two parents were alerted. She then corrected one child, and that family got a correction.
  - The principal added a 7-B-only holiday, marked a class from the office, changed a past day with a reason, and exported the reports.

### 2026-12-08 · Module 6 — People: students, staff & guardians
- **Services** (`src/server/core/people/`):
  - `students`:
    - The register: search by name, admission no. or any 4+ digits of a parent's mobile; filter by class/section and status (active, left, alumni, not yet placed); pagination.
    - Admit a student: details, class & roll, up to 4 parents/guardians. Admission numbers follow the school's own series (`SA260015` after `SA260014`).
    - Edits are patches: only the fields sent change, and the audit entry lists them.
    - Move or place in a section, mark as left (date + reason), readmit, photo, documents.
  - `guardians`:
    - A parent mobile that already exists here is offered as a **sibling link** ("Riya will be added to the same login").
    - Add/remove a parent, choose the main contact (removing the main contact promotes the next one).
    - **Change a login mobile**: OTP to the new number, then every session of that person is signed out.
  - `staff`: list with roles, class-teacher sections and teaching load; add (reuses an existing VPS account by mobile, restores a removed one, Teacher role by default); edit; deactivate with a reason (removes current/upcoming assignments and signs them out of this school); photo; roles.
  - `import`: Excel/CSV for students and staff.
    - Template with drop-downs and an Instructions sheet; headers are matched loosely ("Father's Mobile", "Class/Sec"…).
    - Classes written as 6, VI, 6th, Std. 6, Nur, KG1, or "6-A" in one column; dates as DD/MM/YYYY, "21 Aug 2014", ISO or Excel serials.
    - Checks every row before saving: duplicate admission nos. (file and school), bad mobiles, unknown sections, roll clashes, the same number for both parents. Siblings are found within the file and against the school.
    - The template's grey example row and its made-up numbers are refused, so a forgotten example can never create a real login or send an SMS.
    - One audit entry per import; up to 2,000 rows.
  - `handlers`: a student who leaves keeps read-only family access for `family.leaverAccessDays` (365) — on `StudentLeft` and again at `SessionMadeCurrent` for year-end leavers/alumni. A readmission in between is never undone.
- **Security changes:**
  - A school can change the login mobile only of people who belong to it and nowhere else; a parent or teacher who also uses VPS at another school (or is VPS staff) must change it themselves (`SHARED_ACCOUNT`).
  - Deactivated or removed staff hold **no permissions at all** (`loadGrants`), and the teacher app sends them back to sign-in.
  - Parent phone numbers follow `guardians.contact` (assigned sections only) and the "hide from teachers" setting — in lists, profiles and Excel exports. Exports are audited.
- **Admin screens:**
  - `/admin/students`: status tabs with counts, class filter, search, bulk select → Export / Move, app-activity dot per family.
  - `/admin/students/new`: one page in cards (student, class & admission, parents, address) with a live summary, the sibling banner, "Same as sibling" address, and "Admit & add another".
  - `/admin/students/[id]`: header with class, roll and siblings; Overview, Parents, Class history and Documents tabs; edit, move, mark left / readmit, change a parent's mobile.
  - `/admin/students/import` and `/admin/staff/import`: upload → preview (summary tiles, "Need fixing" filter, editable cells, "Check my changes") → result. The problem list stays pinned on the left while the columns scroll.
  - `/admin/staff` (cards with role chips) and `/admin/staff/[id]` (teaching this year, details, access & roles).
  - Menu: "Admit a student" and "Import staff" added.
- **Teacher app:** My classes, a class roster with one-tap call buttons (when allowed), student profile, and **My profile** (photo, name, email, qualifications, change mobile with OTP).
- **Parent app:**
  - Child profile with class teacher, details, parents (other parents' numbers masked), brothers & sisters and a "Something wrong?" link to the office.
  - The child bar follows the profile in view, and opening a sibling's profile makes them the picked child.
- **Fixes found while testing in the browser:**
  - Uploaded photos (`file:` keys) are now turned into signed URLs in the teacher and parent apps; before, the child bar and teacher avatar would have shown a broken image.
  - Tabs for screens that later modules build (Diary, Results, Requests, Timetable…) show a "Coming to the app soon" screen instead of a 404.
  - The dashboard's staff count leaves out removed staff.
  - `prettyMobile()` replaces nine copies of the same formatting regex.
- **Tests:** `tests/people.test.ts` (25 tests):
  - Admission with new and existing parents, the register and its privacy masks, guardians, OTP mobile change and its cross-school guard.
  - Leaving and readmission against the event handler, staff add/edit/deactivate.
  - Parsing, a **40-row import acceptance test** (40 students and enrollments, 45 parent logins of which 44 are new accounts, sibling links), duplicate files, staff import, and both templates (example rows refused).
  - Full suite: 85 tests.
- Verified in the browser:
  - Admitted a student into Nur-A with a sibling's father (roll 15, siblings shown both ways) and imported an Excel file with good and bad rows.
  - Checked the staff profile and the teacher roster, student and profile pages, including a teacher photo upload.
  - Checked the parent child profile, including the child bar following the sibling links.

### 2026-12-08 · Module 5 — Academic spine & sessions
- **Services** (`src/server/core/academics/`):
  - `sessions`: create (the first one becomes current), edit, delete upcoming, **Make current**.
    - Make current closes last year, applies the year-end decisions, activates draft assignments and raises `SessionMadeCurrent`.
    - Overlapping dates and duplicate names are refused.
  - `structure`: classes (standard Nursery → Class 12 list, custom, rename, reorder, remove if never used), sections per session (letters, room, capacity), subjects per class per session (presets by wing, copy to other classes).
  - `assignments`: one class teacher per section and one teacher per subject per section; the board shows gaps and each teacher's load; drafts can be confirmed together.
  - `enrollment`:
    - One active enrollment per student per session; a mid-year move closes the old one ("transferred") the day before.
    - A student leaving mid-year (TC) keeps their history.
    - Raises `StudentEnrolled` / `StudentLeft`.
    - Roll numbers: alphabetical or last year's order.
  - `rollover`: create next year, copy the structure (sections, subjects, assignments as drafts), per-section promotions and a progress summary.
    - `registerRolloverCopier` lets Timetable copy bell schedules later.
  - Every write checks the session: a closed session is read-only unless the person has `session.edit_closed`, and such corrections are marked in the audit log.
- **New column** `enrollments.outcome` (migration `0002_rollover_outcome`): the decision is stored during rollover but the current year's enrollment stays active until Make current, so attendance keeps working through March.
- **Screens** (`/admin/academics/*`, with a shared tab strip):
  - **Sessions**: a timeline with year progress, "starts in N days", per-session counts, and Make current with a plain-language confirmation.
  - **Classes & sections**:
    - Classes grouped by wing, with section cards (room, students against capacity, class teacher).
    - One-tap "+ Section" letters, plus a picker to add the standard classes.
  - **Subjects**: a class rail, colour badges, a teacher per section for each subject, preset chips, "Copy to classes".
  - **Teachers**: an assignment grid per class (sections × class teacher + subjects).
    - Uses a searchable picker that shows each teacher's load.
    - Has a "By teacher" view, and drafts are shown with dashed borders.
  - **Year-end rollover**: a 5-step guide (next session → copy → promotions → roll numbers → make current) with a promotion tile per section.
  - **Promotion sheet**:
    - Promote / Detain / Leaving for each student, with a target section and "Promote everyone else".
    - The final class completes school and becomes alumni.
    - A save bar with "Save & next section" and a warning about unsaved changes.
- **Common**: `ConfirmDialog` (shows a server error inside the dialog); the session picker labels closed sessions "Closed".
- **Past years stay readable**: section counts and rosters of a closed session show who finished the year there.
- **Tests:** `tests/academics.test.ts` (11 tests) runs a full year:
  - Sessions, classes, sections, subjects, assignments, enrollment moves and a mid-year leaver.
  - Isolation from another school.
  - A complete rollover into 2027-28: promote, detain, leave, graduate, roll numbers, Make current.
  - The closed year is locked, but can be corrected (with an audit entry) by someone holding `session.edit_closed`.
- Verified in the browser: Green Valley rolled over end-to-end from 2026-27 to 2027-28 (14 Class 8 students graduated, 87 placed); viewed the closed 2026-27 year; changed a subject teacher at St. Anthony's from the picker.

### 2026-12-08 · Module 4 — Platform console & new-school onboarding
- **Platform console** (`/platform`):
  - Overview: schools (live / onboarding), active students, staff · parents, people signed in this week.
  - Onboarding list with setup progress, module usage bars, recent activity.
- **Schools** (`/platform/schools`): search, status filter, student/staff counts and setup progress per row.
- **School detail**:
  - Setup checklist, module switches, plan picker, principal card with "Reset password", apps (admin sub-domain, branded parent app, common apps), recent activity.
  - Header actions: Support access, Edit profile, Suspend/Reactivate (reason required; staff are signed out at once), **Export** (a recorded request for now).
- **Onboard-a-school wizard** (`/platform/schools/new`), 5 steps:
  - School (code suggested from the name) → Brand & apps (colour picker, live phone preview) → Plan & modules → Principal → Review.
  - The success screen shows the temporary password once, with copy buttons.
  - If the principal's mobile already has a VPS login, that login is kept, no new password is issued and the screen says so.
  - Creates the school, modules, branded family app client and default roles, runs module seeders and sends the principal an SMS.
- **Plans & modules** (`/platform/plans`): edit each plan's module bundle.
- **App clients** (`/platform/clients`): minimum and latest versions per client; these drive `updateRequired` in `/config`.
- **Audited support access** (`/platform/support`):
  - A reason (10+ characters) and an optional ticket reference are required; access is limited to 30 min, 1 h or 4 h.
  - The read-only viewer shows a banner with the expiry and an "End access" button.
  - Opening, every view and closing are written to the school's own audit log.
  - Backed by a new table `support_grants` (migration `0001_support_access`).
- **Platform audit log** (`/platform/audit`): cross-school, school filter chips, search, expandable before/after, "Load older".
- **School side**:
  - Admin dashboard shows the **setup checklist** while the school is onboarding:
    - 8 required steps and 1 optional step, each with a Start/Open button.
    - **Go live** stays locked until every required step is done.
    - Going live welcomes every teacher and parent in the app and by SMS.
  - **Settings** (`/admin/settings`):
    - Logo upload (PNG/JPG/WebP, max 2 MB) served from a public `/api/schools/{code}/logo` route.
    - School profile and brand colour.
    - Grouped preferences (attendance, marks, diary, privacy, year-end), with module-aware hiding.
    - Read-only module list.
  - **Audit log** (`/admin/audit`): says plainly when VPS support looked at the school's data, and why.
- **Setup-step registry** (`registerSetupStep`): later modules add their own steps without touching the checklist.
- **Fixes:**
  - `Field` now links its label to the input (`id`, `aria-invalid`, `aria-describedby`), which improves accessibility and makes tests reliable.
  - All timestamps (audit rows, dates) are shown in India time whatever the server's time zone.
- **Tests:** `tests/platform.test.ts` (8 tests):
  - Onboarding: plan-filtered modules, principal signs in with the temporary password and holds every permission, unique code, existing account kept.
  - Go-live is blocked until setup is complete, then works once.
  - Support grants are validated, visible only to their owner, can be ended and are audited for the school.
  - Suspending a school revokes its refresh tokens.
- Verified in the browser: onboarded "Sunrise International School", signed in as its new principal and saw the checklist; opened and viewed support access for Green Valley and saw it in Green Valley's own audit log; requested an export.

### 2026-12-08 · Module 3 — Roles & Permissions ★ (added feature)
- **Roles page** (`/admin/roles`):
  - Role cards with colour, built-in/custom badge, a permission meter and member avatars.
  - Explainer strip ("Roles say what · Assignments say where · Always safe").
  - "Add a custom role" tile.
  - Fixed Parent/Student roles shown for clarity.
- **Create / rename / duplicate / delete:**
  - New roles can start blank or as a copy of any role.
  - Names are unique per school, ignoring case.
  - Built-in roles can't be deleted.
- **Permission matrix** (`/admin/roles/[id]`):
  - Grouped by module, with a "select all in module" switch and search.
  - Per-permission scope: **Whole school** or **Assigned only**, with the assignment rule spelled out.
  - "Module off" badges when the school's plan doesn't include a module.
  - Changed rows are highlighted; a floating save bar offers discard/save and warns before leaving with unsaved changes.
- **Staff access** (`/admin/roles/people`): search, filter chips by role (including "No role"), multi-role assignment dialog.
- **Effective access** (`/admin/roles/people/[userId]`):
  - Every permission with its scope and the role(s) it comes from.
  - The person's teaching assignments in words ("Class teacher: 7-B · Mathematics: 6-A, 6-B…").
  - Which apps they can use.
- **Guards:**
  - The Principal role always has every permission, including permissions added by future modules (enforced in the engine). Its matrix is read-only.
  - At least one active staff member must keep "Manage roles & permissions".
  - You can't remove your own access; another principal must do it.
  - "Assigned only" is refused for permissions that are always school-wide.
- **Audit:** `role.created`, `role.updated`, `role.permissions_changed` (with a +added/−removed summary and before/after), `role.deleted`, `staff.roles_changed`.
- **Client helpers:** `PermissionsProvider`, `useCan()`, `<Can>` for client components (the server re-checks every action). Reusable `UrlSearch` box.
- **Teacher app:** "Open the admin panel" link for teachers whose roles include school-wide work (e.g. an Exam coordinator).
- **Tests:** 34 new.
  - The doc's matrix checked across principal, school admin, class teacher, subject teacher and office staff.
  - Assignment rules and module-off denial.
  - A custom "Exam coordinator" role working immediately.
  - Name clash, locked principal, system-role delete, invalid scope, last role manager, self-lockout, and cross-school access.
- **Demo seed:** Neha (EMP010) is now exactly class teacher of 7-B and Maths teacher of 6-A to 8-B.

### 2026-12-08 · Module 2 — Identity, login & app scope
- **Accounts:** one `users` row per mobile number; `devices`, `refresh_tokens`, `otp_codes`, `platform_staff`. The `staff` table is the school membership (one account can belong to two schools).
- **OTP:** 6 digits, keyed-HMAC hash, 5-minute expiry, 5 attempts, rate limits per number and per IP. Console SMS provider in dev; the code is shown on screen when `OTP_PROVIDER=console`.
- **Passwords:** bcrypt; admin login = school code + email/mobile/employee ID + password, then an OTP second step. Teacher can use employee ID + password. Platform login = email + password + OTP.
- **Tokens:** 15-minute access JWT, audience = surface. Rotating refresh token per device, stored hashed, with reuse detection that revokes the whole token family. Admin/platform sessions slide for 30 minutes (12-hour cap); teacher/family last 90 days (1-year cap).
- **Scope builder:** a token holds only what the calling app allows. A branded family app (`family-{CODE}`) sees only that school's children; the common app sees every school.
- **`proxy.ts`:** refreshes web cookies transparently; surface contexts (`getAdminContext`, `getTeacherContext`, `getFamilyContext`, `getPlatformContext`).
- **Login screens:** admin, teacher (OTP or employee ID tabs), parent (common and branded via `?school=CODE`), platform. Includes the "not registered — contact the school office" message, OTP boxes with paste/auto-advance, resend timer, and demo accounts panel (dev only).
- **Shells:**
  - Admin/platform: sidebar, ⌘K palette, session picker with a read-only past-year banner, user menu, and 30-minute idle logout with a warning.
  - Teacher/family: mobile shell with bottom tabs. Teachers get a school switcher; families get a child bar (photo, name, class, grouped by school) that remembers the last child and re-themes to that child's school colour.
- **Home screens:** teacher home (greeting, pending, my classes, quick actions) and family home (child hero, Today cards).
- **Notifications:** inbox for admin, teacher and family (grouped Today/Yesterday/This week, unread dots, mark all read). Opening an alert marks it read, switches to the right child and deep-links.
- **Profile pages:** admin and platform.
- **Sessions:** "Sign out everywhere" plus a normal sign-out.
- **REST v1 for native apps:**
  - `POST /api/auth/v1/otp/send`, `/otp/verify`, `/password/login`, `/token/refresh`, `/logout`
  - `GET /api/{surface}/v1/config` (modules, permissions, min/latest app version, update flags)
  - `GET /api/family/v1/me/children`
  - One error shape; `X-Client-Id`, `X-App-Version`, `X-API-Version` and Deprecation/Sunset headers.
- **Audit:** every login is audited.
- **Demo seed:** 2 schools (St. Anthony's premium, Green Valley standard), 437 students, 25 staff, sibling families across schools, and welcome notifications.

### 2026-12-08 · Module 1 — Foundation
- Next.js 16.5 (App Router, React 19.3, Turbopack), TypeScript strict, Tailwind 4, ESLint, Vitest.
- PostgreSQL 16 + Drizzle ORM. Two roles: `vps_owner` (owns tables, runs migrations) and `vps_app` (runtime role: no superuser, no BYPASSRLS).
- `scripts/rls.sql` turns on and forces RLS with a `tenant_isolation` policy on **every** table that has `school_id`, plus self-read policies for guardian links, staff and notifications.
- Composite tenant foreign keys (`school_id, id`) so a row can never point at another school's row.
- `withTenant` / `withUser` / `withSystem` transaction helpers set `app.school_id`, `app.user_id`, `app.platform`.
- Event bus with a transactional outbox (`emit` inside the transaction; the dispatcher drains after commit; worker script retries with backoff).
- Audit log helper, signed file URLs (HMAC + expiry), typed school settings with defaults, idempotency keys and rate-limit tables, API error shape.
- Module & permission registry (13 modules, 33 permissions), default school roles, platform roles, plans.
- Design system: oklch tokens with a per-school `--brand` override, light/dark mode. Button, inputs, checkbox/switch, badge, card, dialog/sheet, dropdown, tabs, tooltip, popover, progress, avatar, table, skeleton, empty state, stat card, toasts, command palette.
- Landing page with the four surface cards.
- Tests: 7 tenant-isolation tests (cross-school reads return 0 rows; cross-school inserts/moves are rejected; every `school_id` table has forced RLS; the app role cannot bypass RLS).

### 2026-12-08 · Planning
- Read and analysed the 32-page *System Design & Flow Document*.
- Created `PLAN.md`: analysis, architecture, 10 modules with checklists, open-decision defaults, roadmap mapping.
- Created this tracker.

## Pending (next up)
From checking the document page by page against the build (in this order):
- ✅ Privacy notice on a parent's first login (DPDP).
- ✅ English and Hindi screens, switchable on the profile screen (parent and teacher apps; the admin panel stays English).
- ✅ Three-screen tour on first launch, and a short help clip on each main screen.
- ✅ 4-digit app PIN after the first login, for parents and teachers.
- ✅ Fingerprint unlock beside the PIN (WebAuthn).
- ✅ Session picker in the parent app to view past years read-only.
- ✅ Full export of one school's data on request, deletion on request, and the backup and breach-response runbook.
- ✅ Excel export on every admin list, and bulk actions (staff: add a role; requests: approve; students: move).
- ✅ OpenAPI spec per surface and version, the typed api-client, changelogs, contract tests in CI, and the deprecation headers and banner.
- ✅ Installable teacher and parent apps (icons, a school's own app, offline pages and registers, the lock offline).
- ✅ Optional student login (admission number and a password set by a parent; the school picks the classes; read-only).
- ✅ Fees (Module 11): structures, concessions, late fines, counter collection, receipts, dues, reminders, and online payment in the parent app.
- ✅ Alerts on the phone: web push in the installed teacher and parent apps.
- 🟡 Substitution (doc: "Later: substitution, assigning a free teacher for a day when one is absent"): tables (migration 0015), the `timetable.substitute` permission, the service (mark a teacher away, rank free teachers per period by clock time, assign or auto-fill covers with clash checks, hand a class register to a cover, teacher alerts in English and Hindi) and the admin actions are written and type-check. Still to do: the admin Substitutions page, the teacher app's cover periods, REST fields, tests and the demo data. Paused when work moved to the tech-plan rebuild branch.
- Native apps: send FCM tokens' pushes through Firebase once the native apps and their FCM key exist (the tokens are already kept; until then those pushes are logged).

## Decisions log
| Date | Decision | Why |
|---|---|---|
| 2026-12-08 | Next.js 16 App Router + TypeScript + PostgreSQL 16 + Drizzle ORM | Requested stack is Next.js; Drizzle keeps SQL explicit, which suits row-level security |
| 2026-12-08 | Teacher & family apps built as mobile-first PWAs inside the same Next.js app | One codebase now; REST `/api/{surface}/v1` kept for future native apps |
| 2026-12-08 | Fees deferred to Module 11 | Struck out in the sketch (doc open decision) |
| 2026-12-08 | Per-permission scope `school` / `assigned` | Implements "class teacher vs subject teacher are the same role" from the doc |
| 2026-12-08 | `cacheComponents` left off | Every screen is per-user and per-school; request-time rendering keeps the tenant context simple |
| 2026-12-08 | The `staff` table doubles as `school_memberships` | A teacher in two schools has one user and two staff rows; no duplicate table |
| 2026-12-08 | RLS policies applied by `scripts/rls.sql` after every migration (no separate `db:rls`) | New tables with `school_id` can never be missed |
| 2026-12-08 | Student login deferred | Doc open decision; setting `auth.studentLogin` exists and defaults off |
| 2026-12-08 | Custom JWT (jose) + rotating refresh tokens instead of an auth library | Per-app scope, device-bound refresh and reuse detection are core requirements |
| 2026-12-08 | Principal = every permission, enforced in the engine (not only stored rows) | New modules' permissions reach the principal automatically; a school can never lock itself out |
| 2026-12-08 | Assignment rules `class_teacher` / `section` / `subject` per permission | Encodes the doc's "class teacher vs subject teacher" rules without extra roles |
| 2026-12-08 | Permission changes apply on the next page load (no token re-issue) | Permissions are loaded per request from the database; tokens carry identity and app scope only |
| 2026-12-09 | The privacy notice is versioned in code, and read once per version per person | A wording change parents must see bumps the version; one acknowledgement covers every school, but each school's audit log records it |
| 2026-12-09 | The language is the user's setting, not a URL prefix; dictionaries are typed objects | One switch changes the app, alerts and SMS together; TypeScript stops a missing Hindi string; no `[lang]` routes to keep in step |
| 2026-12-09 | Server notes that apps show (attendance and marks locks) carry a code next to the English text | The apps say them in the reader's language; the REST API keeps sending the same English, so nothing breaks for other clients |
| 2026-12-09 | The tour is remembered per person and per app on the server, not on the phone | A teacher who is also a parent sees each app's tour once; a new phone doesn't replay it, and "Take the tour" under More is always there |
| 2026-12-09 | Help clips are animated steps drawn from the app's own words, not video files | They follow the language switch and the school's colour, cost nothing to download on a slow network, and change when a screen changes |
| 2026-12-09 | The app lock is enforced at token refresh; it locks after the access token's life (15 min) away | A screen-only lock can be skipped by reloading; tying it to the refresh means no page or API call works on a locked phone, with no extra check on every request |
| 2026-12-09 | Five wrong PINs sign the phone out instead of a timed lockout | A lost phone can't be guessed open, and the owner gets back in with an OTP they already use |
| 2026-12-09 | Fingerprint is WebAuthn with the phone's own sensor, kept beside the PIN, with wrong tries shared | Nothing biometric reaches the server, each unlock is a fresh signature that can't be replayed, and the PIN is always the fallback |
| 2026-12-09 | A parent's past-year choice is a browser-session cookie for one child; REST takes `?session=` per call | "Apps open in the current session": the choice can't stick around, and a native app keeps its own picker state |
| 2026-12-09 | A past year is seen from its last day (or the day the child left), used in place of today | Every screen already reads "up to today", so the same code shows a past year as it ended, with nothing after it |
| 2026-12-09 | School exports are CSV per table in a ZIP, written by PostgreSQL `COPY` under the school's row-level security | Opens in Excel and imports anywhere; no table can be forgotten; streaming keeps memory flat; RLS makes a cross-school leak impossible even with a wrong filter |
| 2026-12-09 | Deleting a school is VPS-only, needs a suspended school and its code, and waits 30 days | The school is the data fiduciary and asks in writing; a mistaken or malicious click in a school's own panel can't wipe it, and there is time to undo |
| 2026-12-09 | Deletion removes logins that belong to no other school, and keeps one tombstone line | One mobile is one login across schools; a shared parent must keep access to their other child, and VPS must be able to show the deletion happened |
| 2026-12-08 | Support access = a time-boxed `support_grants` row; the viewer runs under the school's own tenant context | VPS staff never get a general bypass; each visit is limited, read-only and visible to the school |
| 2026-12-08 | If a principal's mobile already has a login, onboarding keeps it (no new temp password) | One person, one login across schools; avoids overwriting a password someone already uses |
| 2026-12-08 | Setup checklist is a registry of steps | Each module adds its own go-live requirement without editing the checklist |
| 2026-12-08 | School logos are served from a public route (only keys under that school's folder) | Login screens and parent apps show the logo before anyone signs in |
| 2026-12-08 | Year-end decisions stored on the enrollment (`outcome`) and applied at Make current | The current year keeps running normally while next year is prepared |
| 2026-12-08 | Copied teacher assignments start as drafts; drafts become active at Make current | The office reviews last year's assignments instead of retyping them |
| 2026-12-08 | A principal can correct closed sessions (they hold every permission); others need `session.edit_closed` | Matches the doc's "read-only unless allowed"; every correction is audited |
| 2026-12-08 | A school may change a login mobile only for people who belong to it alone | One mobile is one login across schools; another school must not be able to take over a shared parent or teacher account |
| 2026-12-08 | Inactive or removed staff resolve to no permissions | Deactivation must take effect immediately, not when their token expires |
| 2026-12-08 | Leavers keep read-only family access for a set time, applied by event handlers | Parents can still download past results; the rule lives in one place for TC mid-year and year-end leavers |
| 2026-12-08 | Student/staff updates are patches | Two people editing different fields can't wipe each other's changes |
| 2026-12-08 | Photos stored as `file:<key>`, signed when shown | Files stay private to the school; links expire |
| 2026-12-08 | Template example rows are refused on import | A forgotten example row would otherwise create a real parent login and send an SMS to a made-up number |
| 2026-12-08 | Holidays are read when attendance is marked and reported, not written into the registers | A holiday declared after the fact (rain, mourning) needs no data change, and deleting it restores the days |
| 2026-12-08 | Late counts as attended; Leave does not; holidays and days never taken are left out of % | Matches common Indian school practice and the doc's "holidays excluded" rule |
| 2026-12-08 | Absence alerts only on the same day, once per child, with a correction notice if withdrawn | Parents shouldn't get a "marked absent" alert for last week's back-dated edit, or two alerts for one day |
| 2026-12-08 | Teachers may send yesterday's register if it was never sent | A phone that marked offline yesterday can still deliver it; anything older goes through the office and the audit log |
| 2026-12-08 | The phone makes the idempotency key per submission | The same key survives the offline queue, so a slow first attempt and its retry save once |
| 2026-12-09 | Timetable clashes are compared by clock time, not period number | Junior and senior wings ring different bells; period 2 in one wing can overlap period 3 in another |
| 2026-12-09 | One digest per child per day, claimed by a unique row; later posts are sent straight away | Parents get one evening message instead of ten, and a post made after 6 pm still reaches them |
| 2026-12-09 | Diary dates from 7 days back to 14 days ahead | Teachers can catch up on a missed week or plan ahead without the diary becoming a dumping ground |
| 2026-12-09 | Photos are shrunk on the phone (1600 px JPEG) before upload | Saves parents' and teachers' mobile data; a phone photo is 3–5 MB, the shrunk copy is a few hundred KB |
| 2026-12-09 | "Diary to post" lists only lessons that have already started | Nobody posts homework for a lesson not yet taught; an early-morning list of every lesson would be noise |
| 2026-12-09 | The office can remove diary posts (soft delete, audited) but not edit them | Wrong or inappropriate posts can be taken down at once, while the words stay the teacher's own |
| 2026-12-09 | Copying one section's timetable onto another is not offered | The same teachers would clash in every period; copying a day and the rollover draft cover the real need |
| 2026-12-09 | A marks sheet's status lives on the sheet (assessment), not on each mark | A class's marks are submitted, checked and published together; one row to lock and audit |
| 2026-12-09 | One grading scale per school, defaulting to the report card format's scale | Report cards and results must agree; schools rarely run two scales side by side |
| 2026-12-09 | An exam publishes class by class, and only when every paper of the class is ready | Parents never get half a result; one slow paper doesn't hold the whole school back |
| 2026-12-09 | AB counts as 0; EX is left out of the total | Matches common board practice: an absence is a missed paper, an exemption isn't a paper at all |
| 2026-12-09 | Report cards are cumulative, weighted by each exam's weight | The Annual report card shows the whole year, as CBSE-style formats expect |
| 2026-12-09 | Corrections after publishing notify only the families whose marks changed | Everyone else would get a confusing second message |
| 2026-12-09 | Date sheet edits after publishing update the calendar without a new message | Parents were told once; the calendar always shows the current date |
| 2026-12-09 | Marks entry opens on the paper's or test's date | Nobody enters marks for a paper not yet written |
| 2026-12-09 | Tests can be recorded up to 60 days after they were held | Teachers can catch up on a missed test, but old records aren't quietly rewritten |
| 2026-12-09 | Other teachers see a sheet only once it is published | Draft marks stay with the subject teacher and the checker |
| 2026-12-09 | Report card attendance uses the attendance module's rule | The percentage on the report card matches the one parents see in the app |
| 2026-12-09 | Who a notice reaches is fixed when it is sent | Read counts stay honest; a child admitted next week doesn't inherit last week's notices |
| 2026-12-09 | Edits after sending don't alert anyone again | A typo fix shouldn't buzz 600 phones; the notice shows "Edited after it was sent" |
| 2026-12-09 | Muting a category stops the push only; the inbox keeps everything | Parents can quiet their phone without missing anything; absence alerts and urgent notices always come through |
| 2026-12-09 | Alert wording lives in code with an English and a Hindi version (no templates table) | Every alert is built from live data in its handler; a table of templates would add editing screens nobody asked for |
| 2026-12-09 | Request types are switched off, never deleted | Old requests keep their type and history |
| 2026-12-09 | "The office" is anyone holding `requests.act` school-wide | The school decides through Roles & Permissions who handles office requests; no extra setting |
| 2026-12-09 | A class with no class teacher sends its requests to the office | A request must never wait on nobody |
| 2026-12-09 | Teachers send only to sections they teach (or chosen students in them) | Matches the doc's "teacher announcements to own sections"; whole-school notices stay with the office |
| 2026-12-09 | The seed back-dates rows by matching `created_at = now()` inside the seeding transaction | Postgres `now()` is fixed per transaction, so this reaches exactly the rows the service just wrote, without changing the services for demo data |
| 2026-12-09 | The common app logins (`vps-family`, `vps-teacher`) come from the seed, so CI seeds before testing | They are platform rows every environment needs; the seed is also exercised on every push |
| 2026-12-09 | Isolation tests check both the answer and the database | A 404 alone doesn't prove nothing was written into the other school |
| 2026-12-10 | Bulk approve covers only leave, certificate and meeting requests; each one runs in its own savepoint | A profile correction rewrites a child's record and a question needs a written answer, so both deserve a look; a savepoint keeps one refusal from undoing the others |
| 2026-12-10 | List exports run the page's own query with the page's filters, and `ids=` narrows to the ticked rows | What you see is what you get, permissions and row scope can't drift from the page, and one helper keeps every file looking the same |
| 2026-12-10 | The API contract is zod in `src/server/api/contract`, and the OpenAPI files and client are generated from it and committed | The routes validate with the same schemas, so the spec can't drift from the server; committing the files lets CI compare them with what main has published |
| 2026-12-10 | Every test call is checked against the committed JSON spec, strictly (no fields the spec doesn't list) | An answer that grows a field the spec doesn't list is caught the day it happens, not after an app depends on it; checking the published file, not the zod source, tests what the apps actually get |
| 2026-12-10 | Pages are network-first in the service worker, never cache-first | Parents and teachers must never see yesterday's marks or attendance as today's while they have a network; the saved copy is only for when there is none |
| 2026-12-10 | The service worker applies the app lock to saved pages, and sign-out deletes them | Offline pages hold children's data; a phone left unlocked shouldn't show them past the lock time, and the next person to sign in on a shared phone shouldn't see them at all |
| 2026-12-10 | A student login is its own account (a name, no mobile), linked in `student_logins`, instead of a password on the student row | Sessions, refresh, revoking and audit work as for everyone else; OTP can never reach it; a parent's account is never shared with the child |
| 2026-12-10 | A student is read-only by rule in `api()` (any write on the family surface is refused) and by the `readOnly` flag on screens | One check covers every route, today's and future ones; the screens reuse the past-year and former-student read-only path |
| 2026-12-10 | Notices, requests, notifications and the privacy notice are parents only | The doc gives the student "Own record · View only"; requests are a parent's to raise, and notices are addressed to parents |
| 2026-12-10 | No app lock for a student login, and the eligibility is checked again at every refresh | The student signs in with a password the parent controls; turning it off, a class change or leaving takes effect within 15 minutes |
| 2026-12-10 | Web push written on Node's crypto and `jose`, not a web-push library | It is two short, standard algorithms (RFC 8291 and 8292), checked against the RFC's own example; no new dependency, and tests can point it at a local push service |
| 2026-12-10 | Alerts go only to phones with a live session, and only in the app they are for | Signing out on a shared phone must stop a family's alerts there; a teacher-parent must not get parent alerts in the teacher app; a school's own app shows only its school |
| 2026-12-10 | Push is sent only to the browsers' own push services | The address comes from the phone; an allowlist keeps the server from being used to call addresses inside our network |
| 2026-12-10 | A tap on an alert opens a route that marks it read and switches child or school | The phone's alert and the in-app list behave the same, and a parent never lands on the wrong child's screen |
| 2026-12-10 | Fees built as an optional module (Premium plan), after the first build | The doc keeps it for later and says it must plug in without changing other modules; switched off, a school sees nothing new |
| 2026-12-10 | Amounts are whole rupees, and dues are worked out each time instead of stored | Indian school fees are whole rupees; computed dues can't drift from the structure, concessions and payments |
| 2026-12-10 | Parents pay whole instalments, oldest first; only the counter takes part payments | Keeps online payments simple to follow and reconcile; the office can still accept what a family brings |
| 2026-12-10 | A student's own login neither sees nor pays fees | The doc gives the student "own record, view only", and fees are the parents' business |
| 2026-12-10 | Each school's own Razorpay account and keys, encrypted under `SECRETS_KEY` | The money goes straight to the school; VPS never holds it, and a database leak alone doesn't give anyone the keys |
| 2026-12-10 | An online payment is recorded by whichever arrives first: the phone, the webhook or the reconcile job | Phones lose signal after paying; the order is claimed once, so the other two find it recorded and nothing is counted twice |
| 2026-12-10 | The payment webhook lives at `/api/webhooks/razorpay/{schoolId}`, outside the versioned API | Razorpay calls it, not an app; it has no contract to version, and the school id picks the secret that checks the signature |
| 2026-12-10 | Receipt numbers per school and session, from a counter row (`PREFIX/2026-27/00001`) | Numbers are gapless and readable; a cancelled receipt keeps its number, as auditors expect |
