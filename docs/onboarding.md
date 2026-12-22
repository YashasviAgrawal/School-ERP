# Onboarding a school, and supporting it

The tech plan's phase 6 is "onboard schools 2 to 10": data from Excel, training, a support playbook, and a school's own domain where it is sold. This is that playbook. Part 1 sets a school up in about an hour; part 2 is what each kind of user is told; part 3 answers the calls support gets.

Every button and screen name below is the one in the product. The console is the platform team's panel (`console.yourerp.in`); the admin panel is the school's (`<address>.yourerp.in`); the app is the mobile app, either the common app or the school's own branded one.

## 1. Setting up a school

### Before the call (platform team, 10 minutes)

Ask the school for:

- Its name, board, city, state and PIN code.
- A short **school code** (letters and digits, say `GREENVALLEY`). Students type it in the app, so it goes on their ID cards.
- The **admin panel address** they'd like (`green-valley` becomes `green-valley.yourerp.in`).
- The school colour, and the logo as a square PNG or JPG (at least 256 pixels; letterheads print PNG and JPG).
- The person who will run the admin panel, with their email and mobile number (both is best: the panel sends a code to the mobile after the password).
- Which plan they bought, and whether they start on a trial.
- If they bought a domain of their own: the name (say `erp.greenvalley.edu.in`) and who manages its DNS.

### In the console: Schools > Set up a new school

Five short steps:

1. **School**: School name, School code and Admin panel address (both are checked as you type: a green tick means free), Board, City, State, PIN code.
2. **Plan**: pick the plan, then _Start the school as_ **Trial** ("Take it live from the school's page") or **Live**.
3. **Brand**: School colour (used in the admin panel, the app and on receipts) and App name. The preview shows how the app will look.
4. **First admin**: Name, Email and Mobile number. Either is enough to sign in. A new school starts with **Code after the password** on, so give the mobile number: without one, the admin signs in with the password alone.
5. **Review**, then **Create the school**.

The next screen shows the first admin's sign-in details once. Use **Copy message** and send it to them (WhatsApp is fine); the password isn't shown again. If it's lost, open the school, go to **Admins** and use **Reset password**.

The school is made with its seven roles (school admin, principal, teacher, accountant, front office, parent, student) ready to use.

### The school's page

Open the school from **Schools**. The tabs:

- **Overview**: counts, the **Getting the school ready** checklist, status changes (**Take live**, **Suspend**, **Archive**, each asks for a reason) and the plan with **Change plan**.
- **Details & brand**: the same details, the colour, App name, **Custom domain**, and the logo (upload, replace, remove).
- **Admins**: **Add an admin** and **Reset password** for the school's admins; under _Someone else can't sign in_, find any member of staff by name, email or mobile number and **Reset password** for them.
- **Support view**, **Visits**, **Export** (super admins): see part 3.

Admins, Support view and Export first ask _Why are you opening this school?_. The answer is kept for that school and the school sees it in its own audit log, so write a real reason ("Helping Mrs Rao import students").

### The checklist

The Overview tab's **Getting the school ready** list ticks itself as the school works:

| Step                            | Done when                                   | Who                    |
| ------------------------------- | ------------------------------------------- | ---------------------- |
| School details                  | Board and city are set                      | Console (wizard)       |
| Brand                           | A colour is set (logo optional)             | Console                |
| Plan and modules                | A plan is chosen                            | Console                |
| First admin                     | The school has an admin                     | Console                |
| Admin has signed in             | They signed in and chose their own password | School admin           |
| Staff accounts                  | 3 or more staff                             | School admin           |
| Classes, sections and subjects  | This year has classes                       | School admin           |
| Students and parents            | At least one student                        | School admin or office |
| Fee structure (plans with fees) | At least one class's fee plan is published  | Accounts               |
| Live                            | The school is live                          | Console                |

### The admin's first hour (do it with them on a call)

1. **Sign in** at the address in the message, with the email or mobile number and the temporary password. They're asked to choose their own password straight away.
2. **School profile** (under Settings): the **Office phone**, **Email** and **Website**, the address and board as letterheads print them, the logo if the platform team didn't add one, and the colour. **How the letterhead looks** shows it as they type.
3. **Classes & sections**: on an empty year, **Set up your classes in one go**: pick the classes (_Nursery to Class 5_, _to Class 8_, _to Class 10_, _to Class 12_, or _Class 1 to 10_), the **Sections in each class** and the usual **Subjects**. Class teachers and who teaches what are set later on the same screen.
4. **Staff**: **People > Staff > Add staff** for one person (their sign-in, role and profile in one go; a mobile number to sign in by SMS code, email optional), or **Import from Excel > Staff** for many. Every imported person needs a 10-digit mobile number; the role is written as in Roles & permissions, and blank means Teacher. Add the principal, the accounts office and the front office first.
5. **Students and parents**: **Import from Excel > Students**: **Download the template**, fill it (one row per student; classes as 6, VI, Class 6 or 6A; dates as 21/08/2015; admission and roll numbers left blank are given automatically; the school's own sheet works too, its column names are matched), then **Upload the filled sheet** and **Check, fix and import**: every row is checked and can be corrected before anything is saved. Brothers and sisters with the same parent number are linked. One student at a time: **Students > Admit a student**.
6. **Timetable**: **Timetable > Bell timings** (one set of bell times per wing; a shorter Saturday needs a wing of its own for now), then the **Sections** grid, and **Holidays**.
7. **Calendar**: fill the year. **Add to the calendar** > **Holiday** for each break and festival (registers can't be marked on them, and they are left out of attendance), then the events (sports day, annual day, exhibitions) and the **Parent-teacher meetings**, each for the whole school or some classes. Exams appear once their date sheet is sent, and class tests once teachers set them. Leave **Tell them now** unticked while filling the year in, so families aren't sent a message for each.
8. **Fees** (accounts office): **Fees > Heads & concessions** (**Add a head**, **Add a concession**), then **Fees > Fee plans**: open a class, set its instalments, **Save draft**, **Publish**, and **Copy to other classes**. **Fees > Settings** has the late fine, reminders, receipt numbers and **Paying in the app** (the school's own Razorpay keys).
9. **Notices > Channels**: every message lands in the app with a push; choose when the school also sends SMS or WhatsApp (SMS counts towards the plan's monthly limit; WhatsApp needs the school's approved template).
10. **Privacy > Privacy notice**: **Who families contact** (Name or designation, Phone, Email), then **Save contact**. Parents accept the notice in the app before they see anything else.
11. **Team access**: check everyone's role, and under **Signing out when idle** how long the panel stays open without use (30 minutes to start; 15 for a shared office computer, longer for a private one). Leave **Code after the password** on; if the card names people with no mobile number, add one to their staff profile. The dashboard's **Set up team access** goes there.

When the checklist is green, or the school says so, use **Take live** on the console's Overview tab.

### A school's own domain

Only where it was sold. Set **Custom domain** under **Details & brand**, ask the school to point the name at the platform, and the certificate follows on its own within minutes. The DNS record to give them, and what to check if it doesn't come up, are in [operations.md, section 3](operations.md#3-school-domains).

## 2. Training: what each person is told

Keep it to one sheet each. The admin panel is for staff; teachers, parents and students use the app.

**School admin, principal, accounts and front office (admin panel)**

- Sign in at the school's address with your work email or mobile number and your password, or with an **SMS code** to your mobile.
- When the school asks for it, a right password is followed by **Check your phone**: type the 6-digit code sent by SMS to your mobile. On a computer that is only yours, tick **Don't ask again on this computer for 30 days**; never on a shared one. **Sign out everywhere** (My profile) makes every trusted computer ask again.
- Forgot your password? Sign in with an SMS code, then **My profile** (your name, top right) > **Change password** > _Forgot it? Get a code by SMS_. Or ask the school admin to **Set a new password** for you in **Team access**.
- Every change to a record is in the **Audit log**.
- **Homework & daily log > Diary** shows everything teachers post, by day. **Post to the diary** adds homework, classwork or a note for a section from the office. **Change** (school settings) sets when families hear: one message a day at a time you choose (6 pm unless changed), or as soon as something is posted; and whether parents tap **Seen**, with "Seen by 8 of 30 families" on each post.
- **Daily > Parent requests**: leave, meetings, questions, certificates and corrections that parents send from the app. Leave, meetings and questions go to the class teacher; certificates and corrections come to the office (and anything from a section with no class teacher). Open one to reply, mark it **In review**, approve it (a meeting needs its day and time), **Reject** with a reason, or close it. Approved leave shows the child as **Leave** in the register. A correction changes the student's record when it is approved, in the audit log. **Settings** (on that page) chooses what parents can ask for and when a waiting request reminds the person who has it (48 hours unless changed).
- **Academics > Calendar** shows the year by month or as a list: holidays, events, parent-teacher meetings, exam days and class tests, for the whole school or one class. **Add to the calendar** adds an event, a meeting or a holiday; tick **Tell them now** and the families it is for (and their teachers, or the staff) get a message in the app. Open an event to change it or call it off (they can be told of that too).
- **Daily > Cover** (the principal and the school admin): a teacher away for the day. **Mark a teacher away**: pick them (it says how many periods they have and whose register they keep), a reason if you like (only the office sees it), and leave **Give each period to the best free colleague now** ticked: each period goes to a colleague free then, those who teach that class first, then that subject, then whoever has the lightest day. Change any of them with the picker on the period and **Save**; colleagues are told on their phone and see the periods on **Today**, can log those lessons and mark that register. **In after all** calls it off. A period nobody is free for shows **Nobody is free then**: the office arranges that one itself. Cover can be set for today and the days ahead, not for holidays or past days.
- **Exams > Class tests**: the tests teachers set between exams, coming up, waiting for marks and with marks out. **New test** sets one for any section (teachers set their own in the app). **Who sends marks** is the school's choice: the teacher when they send the marks, after the class teacher or principal checks them, or the office with **Publish to families** on the mark sheet.
- **People > Parents** shows who uses the app and who hasn't signed in yet (send those families a notice with the app link). A parent with a new mobile number: their row > **Change mobile number**, type the new number, **Send code**, and type the code they read out from the new phone. A lost phone: **Sign out of the app**.
- The panel signs you out after a while without use (the school chooses how long). A minute before, **Still there?** asks: **Stay signed in** carries on. Working in any tab of the panel counts, and signing in again brings you back to the page you were on. Save what you are typing before you step away.

**Teachers (app)**

- Choose **Teacher**: your mobile number and a one-time code, or your password.
- Today, the register, the daily log, the diary and marks are all on the phone.
- **Post to the diary** (on Home): **Homework**, **Classwork** or a **Note**, for a section and subject you teach; a class teacher can send a note to the **Whole section**. Families see it in the app at once and hear about it in one message at the school's diary time.
- **Requests** (a class teacher): leave, meeting requests and questions from the parents of your class. **Today** shows how many are waiting. Open one to reply; **Approve leave**, **Fix the meeting** (pick the day and time) or **Answer and close**; **Reject** needs a reason. The parent hears at once. A child on approved leave starts at **LV** in the register, marked _Leave approved_.
- **Class tests** (from **Marks**, or the row on Today): **Set a test** for a section and subject you teach (a class teacher, any subject of the section): a name, the day (only school days are offered), out of how many marks and what it covers. Families are told when it is for a day still to come. Tap a test to come to move or remove it; after the test, **Marks** opens its sheet. The sheet's button says what happens at your school: **Send to families**, **Send to the office** or **Send for checking**.
- **Cover**: when the office gives you a period or a register for an absent colleague you get a message ("Cover today: 6 B Science", with the times), and **Today** lists it among your periods as **Cover for** that teacher: log the lesson as usual, and the register is yours to mark that day. Marked away yourself? **Today** says so, and who takes each of your periods.
- **Coming up** on Home: the next few days on the school calendar for the classes you teach. **Calendar** opens the month (dots for holidays, events, meetings, exams and tests; tap a day) or the list; staff meetings show only to staff. The office adds events and meetings.
- Lock the app with a PIN when it offers one (or **Account > App lock**), so a phone left in the staff room doesn't open the registers.

**Parents (app)**

- Choose **Parent**: your mobile number and the code sent by SMS. Use the number you gave the school at admission.
- With more than one child at the school, switch between them at the top of Home. With children at two schools on the platform, you choose the school after the code.
- A child the app doesn't show, because the school has only the other parent's number (often at a second school): **Account > Link a child**. Find the school, type the admission number and date of birth (on a fee receipt or the ID card), and say whether you are the father, mother or guardian. A code goes by SMS to the parent the school has, with your name in it: ask them for it and type it in. The child is added with you as a second parent, the other parent is told in the app, and the school's audit log shows it. A new school asks you to accept its privacy notice once.
- Accept the privacy notice once. Notifications: **Account > Notifications**. Urgent notices from the school always come through.
- **Diary** on Home: the homework still to do, then each day's homework, classwork and notes by subject. The school sends one message a day listing them. When the school asks, tap **Mark as seen** on each post.
- **Exams and tests** on Home: the next class test or exam paper, or the latest marks. **Class tests coming up** show what each covers; once the marks are out you see your child's mark beside the class average. Tests and exam days are also marked on the **Attendance** calendar.
- **Coming up** on Home: holidays, events, parent-teacher meetings, exams and tests in the next 30 days for your child's class. **Calendar** opens the whole month, or a list; tap a day, then an entry for its time, place and details. A message about an event opens the calendar on its day.
- **Requests**: **New request** for leave (the first day and how many days, and why), a meeting with the class teacher, a question, a certificate or a correction (also **Something wrong? Request a correction** on Home). The app says who it goes to. Each request shows where it is (Sent, In review, then Approved, Not approved or Done) with the school's replies; you hear of every step. **Withdraw** it while it is still open.
- After the first sign-in the app offers a PIN: **Set a PIN** (4 digits, and a fingerprint too on most phones) or **Not now** (later from **Account > App lock**). Forgot it? **Forgot your PIN?** on the lock, then sign in with the SMS code again.

**Students (app, where the school gives them their own sign-in)**

- Choose **Student**: the school code (on the ID card), your admission number and the password the school gave you.
- Forgot it? Your parent or class teacher can ask the school for a new one.

**Giving students their own sign-in (office)**

- **Students** > the student > **App sign-in** > **Give an app sign-in** shows the school code, admission number and a password to pass on (copy it, it isn't shown again). The same card has **Set a new password** and **Switch off**. A student who leaves (marked left, a transfer certificate, or leaving at year end) is switched off at once. Parents' access doesn't change with it.

## 3. Support playbook

Start every call with: which school, who (name and role), and what they see on the screen, word for word. Most answers below are things the school can do itself; say where, so they can next time.

### Signing in

| They say                                                           | What it is                                                                                              | What to do                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "The code never came"                                              | The number isn't the one the school has, or SMS is slow                                                 | Ask the office to check the number on the student's record (parents) or in Team access (staff). Codes can be asked for once every 30 seconds and 5 times an hour; each works for 5 minutes.                                                                                                                                                                                                                        |
| "That code is wrong or has expired"                                | A mistyped or old code                                                                                  | Ask for a new code; only the latest one works, and 5 wrong tries end it.                                                                                                                                                                                                                                                                                                                                           |
| "Too many wrong attempts. Try again in N minutes"                  | 5 wrong passwords (or codes) for that email or number                                                   | Wait the minutes shown (15 at most), or sign in with an SMS code meanwhile. A new password set by the school admin or the platform team lifts the lock at once.                                                                                                                                                                                                                                                    |
| Staff forgot their password                                        |                                                                                                         | They sign in with an SMS code and use **My profile > Change password > Forgot it? Get a code by SMS**. Without a mobile number, a school admin uses **Team access** > the person > **Set a new password** (a temporary password, changed at their next sign-in; they're signed out everywhere).                                                                                                                    |
| "…also uses another school, so their password is theirs to change" | The person works at two schools on the platform; one school can't change a password the other uses      | The SMS code route above. With no mobile number either: the platform team checks who's calling, then opens either school in the console, **Admins** > _Someone else can't sign in_, finds them and uses **Reset password**. The temporary password works at every school they use; they're signed out at each, and each school's audit log records it.                                                             |
| The school admin forgot theirs                                     |                                                                                                         | Another admin of the school uses Team access, or the platform team uses **Admins > Reset password** in the console.                                                                                                                                                                                                                                                                                                |
| A student forgot theirs                                            |                                                                                                         | The office: the student's profile > **App sign-in** > **Set a new password**.                                                                                                                                                                                                                                                                                                                                      |
| "The code after my password never comes"                           | The code goes by SMS to the mobile number on the person's account, which may be old or mistyped         | Wait 30 seconds and use **Send a new code**. Check the last four digits shown on the screen. If the number is wrong, a school admin corrects it on the person's staff profile (**People > Staff**). In a hurry, they can sign in with **SMS code** to the right number. A school admin can turn the step off in **Team access** > **Code after the password**, but it protects every password, so turn it back on. |
| "It asked for a code on my own computer again"                     | The 30 days are over, the password changed, or someone used **Sign out everywhere**                     | Type the code and tick **Don't ask again on this computer for 30 days** again. A browser's private window, or clearing its cookies, also forgets it.                                                                                                                                                                                                                                                               |
| "The panel keeps signing me out"                                   | The school's idle limit: the admin panel signs out after that long without use, with a minute's warning | A school admin makes it longer in **Team access** > **Signing out when idle** (up to 4 hours). Signing in again returns to the same page; anything typed and not saved is lost. The console signs the platform team out after 15 minutes.                                                                                                                                                                          |
| "The app wants a PIN I don't remember"                             | The app lock: a PIN kept on that phone only, which the school can't see or reset                        | **Forgot your PIN?** on the lock, then sign in again with the mobile number and the SMS code (teachers can use their password); a new PIN from **Account > App lock**. Five wrong PINs sign them out on their own.                                                                                                                                                                                                 |
| "Your student sign-in is switched off"                             | The office switched it off, or the student left                                                         | The office switches it on from the profile (a new password); a student who left is re-admitted first.                                                                                                                                                                                                                                                                                                              |
| "This school's account is paused"                                  | The school is suspended in the console                                                                  | Only the platform team: Overview > **Take live**, after the reason for the suspension is settled.                                                                                                                                                                                                                                                                                                                  |
| A parent sees no child, or a child is missing                      | The parent's number isn't on that student's record                                                      | The office adds or corrects the guardian on the student's record. Or the parent adds themselves in the app: **Account > Link a child**, with a code sent to the parent the school has. Parents of a student who has left lose access at once.                                                                                                                                                                      |
| "No student at … has that admission number and date of birth"      | **Link a child** found no match: a mistyped admission number or date, or the wrong school               | Read them out from the student's record. Five misses in an hour stop it for the hour; the office can add the parent instead (**Students** > the student > **Add a parent or guardian**).                                                                                                                                                                                                                           |
| The **Link a child** code went to a number nobody uses             | The code goes to the first parent the school has, the primary one first                                 | The office corrects that parent's number on the student's record, or adds the asking parent itself.                                                                                                                                                                                                                                                                                                                |
| A lost or stolen phone                                             |                                                                                                         | Team access > the person > **Sign out on every device**. For yourself: My profile > **Where you're signed in** > **Sign out everywhere**, then change the password.                                                                                                                                                                                                                                                |
| A parent changed their mobile number                               | The number is their sign-in, so the app can't find their children under the new one                     | The office: **People > Parents** > the parent > **Change mobile number**, with the code sent to the new number. Every child follows; their phones sign in again with the new number. If the panel says they also use another school, add the new number to the child as a second parent, or the platform team changes it.                                                                                          |
| A parent's phone is lost or stolen                                 |                                                                                                         | The office: **People > Parents** > the parent > **Sign out of the app**. The new phone signs in with the same number and an SMS code.                                                                                                                                                                                                                                                                              |

### Day to day

| They say                                                 | What to check                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A notice didn't reach a parent                           | It's always in the app's **Alerts**. For the push: the app's notifications are allowed on the phone, and the category isn't muted in **Account > Notifications** (urgent notices ignore mutes). For SMS or WhatsApp: **Notices > Channels**, the plan's monthly SMS limit, and the school's WhatsApp template.                                       |
| A wrong receipt                                          | **Fees > Receipts** > the receipt > **Cancel receipt** (it keeps its number and the reason), then collect again.                                                                                                                                                                                                                                     |
| "Marks changed after the results were out"               | Changes after publishing are allowed and recorded: the **Audit log** shows who changed what, from what to what.                                                                                                                                                                                                                                      |
| "Who opened this child's record?"                        | **Privacy > Who opened records**.                                                                                                                                                                                                                                                                                                                    |
| A parent asks for their data, a correction or a deletion | Parents ask from **Account > Privacy** in the app; the office answers in **Privacy > Requests**. **Make the copy** builds a ZIP and the family is told in the app when it is ready (it's kept 14 days). Deletion only after the child has left; receipts and registers are kept.                                                                     |
| The school moved, or its phone or logo changed           | **Settings > School profile**: change it and **Save**; certificates, report cards and receipts made from then on show it. A receipt already made keeps the old letterhead until **Fees > Receipts** > the receipt > **Make the PDF again**. The name, school code and panel address are changed by the platform team (console, **Details & brand**). |
| A child joins next April                                 | Once the year's end is near, **Year-end promotion > Set up 2027-28** (next year's name; it copies the classes). Then **Students**, the **next year** tab, **Admit a student**, or choose next year under **Joining in** on the form. The parents can sign in from that day; the roll number is given in name order when this year closes.            |
| "I didn't get a message for today's homework"            | The school sends the diary once a day at its own time (the strip at the top of **Homework & daily log > Diary**); until then a post shows **Families hear at 6 pm**. It is in the app's Diary as soon as it's posted.                                                                                                                                |
| A teacher can't send a note to the whole section         | Only a section's class teacher can; check **Classes & sections** > the section > class teacher for this year. The office can post to any section from the admin panel.                                                                                                                                                                               |
| A parent's leave isn't on the register                   | Only approved leave is: **Daily > Parent requests** > Closed shows whether it was approved, and by whom. The register starts those children at Leave; a mark saved earlier for that day is changed from Absent to Leave when the leave is approved.                                                                                                  |
| "The class teacher hasn't answered my request"           | **Daily > Parent requests**: the office sees every request and can answer any of them. A request waiting longer than the school's reminder time shows **Overdue**, and the person who has it was reminded once.                                                                                                                                      |
| A parent can't find **Requests** in the app              | The school's plan includes parent requests (console) and **Daily > Parent requests > Settings** has the kind ticked. A child with no section can't send one.                                                                                                                                                                                         |
| "Who changed this?"                                      | The **Audit log**, filtered by person or action.                                                                                                                                                                                                                                                                                                     |

### Looking at a school from the console

Use **Support view** to see what the school sees: how many people it has by audience, its roles, recent changes and sign-ins. It is read-only. Opening it asks for a reason; the school sees every visit, with the reason, in **Audit log > Platform visits**, and the console lists them under **Visits**. Never ask a user for their password or a code.

### When it's a bug

1. Get the time, the screen, the exact words and the person's role. The error pages show nothing technical; Sentry has the detail.
2. In Sentry, filter by the `school_id` tag (and `role`); a report from the API carries `request_id`.
3. Search the logs in CloudWatch for that `req.id` (the query is in [operations.md, section 5](operations.md#5-monitoring)).
4. If data looks wrong rather than broken, check the Audit log before anything else: most "the system changed it" calls are a person's change, with their name on it.
5. Restores, one file or one table, are in [operations.md, section 4](operations.md#4-backups-and-restores). Never restore over a live school without a written yes from it.

### Ending with a school

**Export** (super admins) makes a ZIP of everything the school has, kept for 7 days. **Archive** closes the school: nobody signs in, it leaves the lists, and its data stays until it is deleted.
