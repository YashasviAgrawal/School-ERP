# The simple admin panel

The admin panel had grown to 30 menu entries under seven headings. Principals and owners, who are not software people, had to read the whole menu to find anything. This plan makes the panel work the way they think: a few plain words, every job for one thing in one place, and the day's picture on the first screen.

## Who it is for

- **Principal and owner**: look in once or twice a day: is everyone here, how much fee came in, what needs a decision. Rarely set anything up.
- **Office staff**: admissions, certificates, parents' calls, notices.
- **Accountant**: the fee counter, receipts and dues.
- Teachers work in the app. When they open the panel, they see only what their role allows.

## Rules for every screen

1. **Ten areas in the menu, in the order of a school day**: Dashboard, Students, Attendance, Fees, Exams and results, Timetable, Homework, Notices, Staff, Settings. One flat list, no group headings, a count beside an area that needs someone (registers not marked, families who owe, parent requests waiting).
2. **An area's pages are pill tabs at the top of the page**, so the menu never changes under you: choosing Fees shows Collect fees, Receipts, Who owes, Overview and the set-up pages as tabs above the page.
3. **One home for each job.** A page lives in one area only. Search (Ctrl K) still finds every page, person and record.
4. **One main action per screen, in lime**: Collect fee on the dashboard, Add a student on the student list, the page header's own button. Everything else is deep green or an outline.
5. **"Add …" is that page's main button**, not a menu entry.
6. **Class first.** Exams start from the class: pick a class, then its results, publishing, exam timetable, question papers, class timetable and class teacher are on one screen.
7. **The dashboard answers "how is the school today?"** without a click, and each number opens the page behind it.
8. **What needs someone's attention is shown first**, in orange or red with a word ("3 overdue", "Due"), and the button that deals with it.

## Design system (School Growth Lab)

The whole product, the admin panel, the console and the app, follows the School Growth Lab design system (its tokens are in `packages/ui/src/styles.css` for the web and `packages/ui/src/tokens.ts` for the app, e-mails and PDFs).

| Token       | Light                        | Dark                  | Use                                                                         |
| ----------- | ---------------------------- | --------------------- | --------------------------------------------------------------------------- |
| Page        | `#F6F6F6`                    | `#0A0A0A`             | The ground behind the cards.                                                |
| Surface     | `#FFFFFF`                    | `#141414`             | Cards: radius 20, no border, no shadow.                                     |
| Ink / muted | `#0A0A0A` / `#6B6B6B`        | `#F6F6F6` / `#A3A3A3` | Text.                                                                       |
| Line        | `#E3E3E3` (strong `#858585`) | `#262626`             | Dividers; input borders use the strong line.                                |
| Deep green  | `#14532D`                    | lime                  | Primary buttons, headings, links; the deep green card with the Seed device. |
| Lime        | `#9DD32A` (text `#142400`)   | `#9DD32A`             | The one main action, the picked tab, checked controls, progress.            |
| Lime soft   | `#D6F2A1`                    | `#22300F`             | The selected menu row, avatars, success badges.                             |
| Orange      | `#F28A3E` (soft `#FDE7D6`)   |                       | Waiting, due, part paid. Admin panel and app only, never decoration.        |
| Red         | `#C2363E` (soft `#F9E0E1`)   |                       | Absent, overdue, cancelled.                                                 |

- **Type**: Geist for everything, Geist Mono for IDs, receipt numbers and amounts in tables. Sentence case, no exclamation marks. Money in Indian grouping (₹1,52,000).
- **Controls**: 52, 44 and 36 px tall; inputs radius 14; buttons and chips are pills. Focus is a 2 px ink ring 3 px outside the control.
- **Fee words** are fixed: Paid, Part paid, Due, Overdue, Waived. **Attendance letters**: P, A, L (leave), H, with LT for late.
- **Every status has a word as well as a colour.**
- **The logo**: the Seed S (two half-discs) with "school growth lab" in lowercase; the large Seed device sits cropped in the corner of deep green cards (the month's fees, the sign-in panel). Both are drawn from the logo's geometry in `packages/ui/src/components/brand.tsx` and `apps/mobile/src/components/seed.tsx`; the brand kit's own SVG files can replace the paths without changing any caller.
- **A school's own colour** stays on its logo, its PDFs and its own white-label app. The panel and the system's own app always use this palette.

## The menu

| Area                  | Its pages (pill tabs)                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Dashboard**         | Today · Reports                                                                                                |
| **Students**          | All students · Parents · Certificates · Promote to next year · Import from Excel                               |
| **Attendance**        | Today · Monthly report                                                                                         |
| **Fees**              | Collect fees · Receipts · Who owes · Overview · Fee types · Fees by class · Fee settings                       |
| **Exams and results** | Exams by class · All exams · Class tests · Report cards · Question papers · Grading scale                      |
| **Timetable**         | Class timetable · Teachers' timetables · Cover for absent teachers · School calendar · Holidays · Bell timings |
| **Homework**          | Diary · Daily log · Syllabus and pacing                                                                        |
| **Notices**           | Announcements · Parent requests · How families are told                                                        |
| **Staff**             | All staff · Classes and class teachers · Subjects                                                              |
| **Settings**          | School profile · Roles and permissions · Team access · Privacy · Audit log                                     |

People see only the areas and pages their role and the school's plan allow. An area with nothing left for them disappears. The menu's foot has the person's own menu (My profile, Light or dark screen, Sign out).

## The dashboard (the principal's first screen)

From top to bottom:

1. **Greeting and today**: "Good morning, Anita", the date, and whether today is a school day or a holiday.
2. **The day in numbers**: four large tiles, each opening its page:
   - Attendance today: % present, absent count, and registers still to mark.
   - Fees today: amount collected and the number of receipts, with this month's total.
   - Students: on the roll, with admissions this month.
   - Teachers: on the staff, with teachers away today.
3. **Needs your attention**: parent requests waiting (overdue first), registers not marked, teachers away without cover, notices waiting to go out. Each row has the button that deals with it.
4. **Fees**: collected on each of the last ten school days (today's bar in lime), the latest payments, and a deep green card with this month's collection against what is due and **See who is due**.
5. **Attendance this week**: a bar for each school day, the lime bar for today.
6. **Coming up**: the next holidays, events, parent-teacher meetings and exams.
7. **Latest announcements**: with how many families have read each.
8. **Do it now** (quick actions): Add a student, Collect a fee, Mark attendance, Send an announcement, Issue a certificate, Cover for a teacher, Add a teacher.
9. **Getting the school ready** (admins, while set-up is unfinished): open while a required step is left; after that one line with the next step and **Show the steps**.

Everything comes from one call (`GET /dashboard`). Each block is there only for someone whose role opens the page behind it (a teacher sees their own classes' attendance and requests, and no fees, staff or school-wide figures), and only if the school's plan has it. The figures come from the same code as the pages behind them, so the dashboard and those pages always agree.

## Exams, class first

- **Exams** opens on the **classes**: one card per class with its students, the current exam, how much of the marks are in, and whether results are out. A **Create an exam** button sits on top.
- A **class** page has the exam to look at (chips: Periodic test 1, Half-yearly…; the one the class is busy with is chosen, and a dot says where each stands), then six big tiles, each with a line on where it stands:
  - **Results**: each student's marks, total, grade and rank for that exam, and **publishing**: what is still missing, then one button; families are told.
  - **Exam timetable**: this class's papers in that exam (day, time, maximum marks), with **Make the date sheet** or **Change the timetable**.
  - **Marks**: each section's mark sheets: entered, checked, still to come.
  - **Question papers**: the class's paper blueprints and the papers made from each, and **Make a question paper**.
  - **Class timetable**: each section's week, read-only, with **Change the timetable** opening the timetable editor on that section.
  - **Class teacher**: who it is for each section, changed with one pick; a teacher away for a day is covered under **Cover for an absent teacher**.
- The exam list with every class's progress stays under **All exams**; an exam's own page is still where its date sheet is sent to families.
- A teacher with marks to enter or check sees **Marks to enter** and **Marks to check** at the top of Exams, and only the sections they teach below.

## Students

- **All students** opens with a strip on top: **On the roll** (in lime: how many study this year, in how many classes and sections), **New this month** (admitted since the 1st; tap it to list just them, tap again for everyone) and **Do it now** (issue a certificate, parents, promote to next year, by permission).
- Under it, a chip per class with how many study in it (**All classes** first): one tap lists that class. The search, section and status filters stay on the list.

## Teachers

- **All teachers and staff** with what each teaches; **Add a teacher** opens the form at once. Each row has **Assign**: pick a section, then class teacher and/or subjects, each choice saying who has it now.
- A **teacher's page**: what they teach this year, section by section, with a **×** to take them off a subject or the class teacher job (and **Undo**), **Assign a class**, and **their week** period by period.
- **Classes and class teachers**, **Subjects and who teaches them**: assigning a class to a teacher.
- **Timetable** and **Teachers' timetables**: the week grid per section and per teacher.
- **Cover for an absent teacher**: today's periods and registers given to free colleagues.

## Checklist

- [x] **U1** Colour system from the reference; the two-level menu (main menu, an area's own menu sliding over it, back arrow); the ten areas; breadcrumbs and search from the same menu. (Replaced by G1 and G2.)
- [x] **U2** The dashboard: `GET /dashboard` with the day in numbers, what needs attention, the week's attendance, coming up and latest announcements, each by permission; the new dashboard page.
- [x] **U3** Exams class first: the classes page, the class page with results, publishing, exam timetable, question papers, class timetable and class teacher; the exam list moves to **All exams**.
- [x] **U4** Teachers: Add a teacher straight from the menu, assigning classes from the teacher list, a teacher's week on their page.
- [x] **U5** Students: the student list's top strip (on the roll, new this month, by class) and actions in reach.
- [x] **U6** Every area checked in the browser at desktop and phone width; the onboarding guide's menu paths updated.
- [x] **G1** School Growth Lab tokens, Geist and Geist Mono, and the shared parts (buttons, badges with words, cards without borders, pill tabs, the Seed S, FeeStatus, Alert).
- [x] **G2** One flat menu in the order of a school day with counts; an area's pages as pill tabs; the person's menu at the foot.
- [x] **G3** The dashboard from the walkthrough (fees by day, the month's fees card, latest payments), one lime action per screen, sign-in pages on deep green.
- [x] **G4** The console in the same system.
- [x] **G5** The app on the same system: colours, Geist, P/A/L/H, lime-soft avatars, the Seed S on the first screen.
