# The simple admin panel

The admin panel had grown to 30 menu entries under seven headings. Principals and owners, who are not software people, had to read the whole menu to find anything. This plan makes the panel work the way they think: a few plain words, every job for one thing in one place, and the day's picture on the first screen.

## Who it is for

- **Principal and owner**: look in once or twice a day: is everyone here, how much fee came in, what needs a decision. Rarely set anything up.
- **Office staff**: admissions, certificates, parents' calls, notices.
- **Accountant**: the fee counter, receipts and dues.
- Teachers work in the app. When they open the panel, they see only what their role allows.

## Rules for every screen

1. **Ten plain words in the menu**: Dashboard, Students, Teachers, Attendance, Exams, Fees, Homework, Announcements, Reports, Settings. No group headings. Big rows, big icons.
2. **An area opens its own menu.** Choosing Students slides the Students menu over the main menu: everything to do with students, and a back arrow to the main menu. You stay in that menu while you work in the area.
3. **One home for each job.** A page lives in one area only. Search (Ctrl K) still finds every page, person and record.
4. **Class first.** Exams start from the class: pick a class, then its results, publishing, exam timetable, question papers, class timetable and class teacher are on one screen.
5. **The dashboard answers "how is the school today?"** without a click, and each number opens the page behind it.
6. **What needs someone's attention is shown first**, in amber or red, with the button that deals with it.

## Colour system (from the reference)

The reference is a calm, light design: white cards on a light grey ground, one bright lime for what matters, near-black text, generous rounded corners.

| Token            | Light                       | Use                                                                                             |
| ---------------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| Lime             | `#B4E05B`                   | Primary buttons, the active menu row, highlight cards, chart bars. Always with dark text on it. |
| Lime soft        | `#EEF7D9`                   | Tinted cards and the selected row's background.                                                 |
| Lime ink         | `#1C2A0C`                   | Text and icons on lime.                                                                         |
| Green            | `#4A7C12`                   | Links, active icons, focus rings and small green text on white (readable, 4.9:1).               |
| Ground           | `#F4F5F1`                   | The page behind the cards.                                                                      |
| Card             | `#FFFFFF`                   | Cards, with a soft shadow and no hard border.                                                   |
| Text             | `#16181D` / muted `#6B7079` | Headings and body / secondary text.                                                             |
| Red, amber, blue | as before                   | Absent and overdue, waiting, information. Never decoration.                                     |

In dark mode the lime stays (it reads well on dark grey) and the green for text turns lighter. Corners are 22 px on cards; buttons and chips are pills.

**The school's own colour** stays on its logo, its PDFs (certificates, report cards, receipts) and the parents' and teachers' app. The panel itself always uses this palette, so every school's panel is equally readable.

## The menu

| Main menu         | Its own menu                                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dashboard**     | (none)                                                                                                                                                               |
| **Students**      | All students · Add a student · Parents · Certificates · Promote to next year · Import from Excel                                                                     |
| **Teachers**      | All teachers and staff · Add a teacher · Classes and class teachers · Subjects and who teaches them · Timetable · Teachers' timetables · Cover for an absent teacher |
| **Attendance**    | Today · Month by class · School report                                                                                                                               |
| **Exams**         | Exams by class · All exams · Class tests · Report cards · Question papers · Grading scale                                                                            |
| **Fees**          | Collect fees · Receipts · Who owes · Fee overview · Fee types · Fees by class · Fee settings                                                                         |
| **Homework**      | Diary · Daily log · Syllabus and pacing                                                                                                                              |
| **Announcements** | Announcements · Send an announcement · Parent requests · School calendar · How families are told                                                                     |
| **Reports**       | (none: one page of every report)                                                                                                                                     |
| **Settings**      | School profile · Bell timings · Holidays · Roles and permissions · Team access · Privacy · Audit log                                                                 |

People see only the areas and entries their role and the school's plan allow. An area with nothing left for them disappears.

## The dashboard (the principal's first screen)

From top to bottom:

1. **Greeting and today**: "Good morning, Anita", the date, and whether today is a school day or a holiday.
2. **The day in numbers**: four large tiles, each opening its page:
   - Attendance today: % present, absent count, and registers still to mark.
   - Fees today: amount collected and the number of receipts, with this month's total.
   - Students: on the roll, with admissions this month.
   - Teachers: on the staff, with teachers away today.
3. **Needs your attention**: parent requests waiting (overdue first), registers not marked, teachers away without cover, notices waiting to go out. Each row has the button that deals with it.
4. **Attendance this week**: a bar for each school day, the lime bar for today.
5. **Coming up**: the next holidays, events, parent-teacher meetings and exams.
6. **Latest announcements**: with how many families have read each.
7. **Do it now** (quick actions): Add a student, Collect a fee, Mark attendance, Send an announcement, Issue a certificate, Cover for a teacher, Add a teacher.
8. **Getting the school ready** (admins, while set-up is unfinished): open while a required step is left; after that one line with the next step and **Show the steps**.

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

- [x] **U1** Colour system from the reference; the two-level menu (main menu, an area's own menu sliding over it, back arrow); the ten areas; breadcrumbs and search from the same menu.
- [x] **U2** The dashboard: `GET /dashboard` with the day in numbers, what needs attention, the week's attendance, coming up and latest announcements, each by permission; the new dashboard page.
- [x] **U3** Exams class first: the classes page, the class page with results, publishing, exam timetable, question papers, class timetable and class teacher; the exam list moves to **All exams**.
- [x] **U4** Teachers: Add a teacher straight from the menu, assigning classes from the teacher list, a teacher's week on their page.
- [x] **U5** Students: the student list's top strip (on the roll, new this month, by class) and actions in reach.
- [x] **U6** Every area checked in the browser at desktop and phone width; the onboarding guide's menu paths updated.
