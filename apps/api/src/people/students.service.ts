import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  type AddDocument,
  type AdmitStudent,
  type AttachFile,
  type EnrolmentView,
  type GuardianInput,
  type GuardianLookup,
  type GuardianView,
  type MoveStudent,
  type MyChild,
  type SetStudentStatus,
  type StudentAppSignIn,
  type StudentDetail,
  type StudentListItem,
  type StudentPage,
  type StudentQuery,
  type UpdateGuardian,
  type UpdateStudent,
  GENDER_LABEL,
  RELATION_LABEL,
  STUDENT_STATUS_LABEL,
  maskPhone,
  sectionLabel,
  todayIn,
} from "@erp/contracts";
import { Prisma } from "@erp/db";
import { can, scopeOf } from "../auth/access";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { FILE_STORE, type FileStore } from "../files/store";
import { assignedSectionIds, currentSession } from "../academics/academics.service";
import { listWorkbook } from "./excel";
import { currentClassLabels, linkGuardian, lookupGuardian, nextAdmissionNo, syncParentAccess } from "./guardians";
import { familyVisible, leaverRule, leftWindow } from "./leavers";
import { giveSignIn, signInState, switchOffSignIn } from "./student-sign-in";

type Query = Omit<StudentQuery, "status" | "limit"> & { status: "active" | "left" | "tc_issued" | "all"; limit: number };
export type Admission = Omit<AdmitStudent, "guardians"> & { guardians: (Omit<GuardianInput, "phone"> & { phone: string })[] };

const PROFILE_KEYS = [
  "name",
  "gender",
  "dateOfBirth",
  "admissionDate",
  "bloodGroup",
  "category",
  "religion",
  "motherTongue",
  "address",
  "previousSchool",
] as const;

const sectionFull = (label: string, capacity: number) =>
  new AppError("SECTION_FULL", `${label} is full (${capacity} students). Raise its capacity in Classes, or pick another section.`, HttpStatus.CONFLICT);

/**
 * Students: admission, profile, the section each year, status, guardians,
 * photo and documents. Teachers with "own classes only" see the students of
 * the sections they teach this year, and nobody else's (not found).
 */
@Injectable()
export class StudentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly files: FilesService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /** null: every section; otherwise the sections this member may see students of. */
  private async visibleSections(tx: Tx, c: SchoolCtx): Promise<string[] | null> {
    return scopeOf(c.who, "students.view") === "assigned" && !can(c.who, "students.manage") ? assignedSectionIds(tx, c.who.schoolId, c.who.membershipId) : null;
  }

  private photoUrl(photo: { key: string } | null | undefined) {
    return photo ? this.store.signDownload(photo.key, { inline: true, expiresInSec: 15 * 60 }) : Promise.resolve(null);
  }

  /**
   * The signed-in parent's children in this school (a student: themselves),
   * with this year's class, for the app's child switcher. Anyone else: none.
   */
  myChildren(c: SchoolCtx): Promise<MyChild[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      if (c.who.audience === "staff") return [];
      const year = await currentSession(tx, schoolId);
      const upcoming = await tx.academicSession.findMany({ where: { schoolId, status: "upcoming" }, select: { id: true } });
      const years: string[] = [year.id, ...upcoming.map((y) => y.id)];
      const include = {
        photo: { select: { key: true } },
        // this year's class, or next year's for a child admitted ahead
        enrolments: {
          where: { sessionId: { in: years } },
          include: { session: { select: { name: true, status: true } }, section: { include: { class: { select: { name: true } } } } },
        },
      } as const;
      type Row = Prisma.StudentGetPayload<{ include: typeof include }>;
      let rows: { s: Row; relation: string | null }[];
      const rule = await leaverRule(tx, schoolId);
      if (c.who.audience === "parent") {
        // studying children first, then those who left within the school's window (read-only)
        const links = await tx.studentGuardian.findMany({
          where: { schoolId, userId: c.who.userId, student: familyVisible(rule) },
          include: { student: { include } },
          orderBy: [{ student: { status: "asc" } }, { student: { name: "asc" } }],
        });
        rows = links.map((l) => ({ s: l.student, relation: RELATION_LABEL[l.relation as keyof typeof RELATION_LABEL] ?? null }));
      } else {
        const login = await tx.studentLogin.findFirst({ where: { schoolId, userId: c.who.userId }, select: { admissionNo: true } });
        const s = login ? await tx.student.findFirst({ where: { schoolId, admissionNo: login.admissionNo }, include }) : null;
        rows = s ? [{ s, relation: null }] : [];
      }
      // the years each child was in a class here, newest first (for the read-only year picker)
      const past = await tx.enrolment.findMany({
        where: { schoolId, studentId: { in: rows.map((r) => r.s.id) }, session: { status: { in: ["current", "closed"] } } },
        select: {
          studentId: true,
          session: { select: { id: true, name: true, startsOn: true } },
          section: { select: { name: true, class: { select: { name: true } } } },
        },
        orderBy: { session: { startsOn: "desc" } },
      });
      return Promise.all(
        rows.map(async ({ s, relation }) => {
          const left = leftWindow(s, rule);
          // still in class until the year-end, even when decided to leave then (a leaver: the class they left)
          const e = s.enrolments.find((x) => x.sessionId === year.id && (x.status !== "left" || s.status === "active" || !!left)) ?? null;
          const ahead = s.enrolments.some((x) => x.sessionId === year.id) ? null : s.enrolments.find((x) => x.session.status === "upcoming");
          return {
            id: s.id,
            name: s.name,
            admissionNo: s.admissionNo,
            classLabel: e ? sectionLabel(e.section.class.name, e.section.name) : null,
            rollNo: e?.rollNo ?? null,
            photoUrl: await this.photoUrl(s.photo),
            relation,
            joining: ahead ? { year: ahead.session.name, classLabel: sectionLabel(ahead.section.class.name, ahead.section.name) } : null,
            left,
            years: past
              .filter((p) => p.studentId === s.id)
              .map((p) => ({
                id: p.session.id,
                name: p.session.name,
                classLabel: sectionLabel(p.section.class.name, p.section.name),
                current: p.session.id === year.id,
              })),
          };
        }),
      );
    });
  }

  private async findStudent(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Student");
    const s = await tx.student.findFirst({ where: { id, schoolId: c.who.schoolId }, include: { photo: { select: { key: true } } } });
    if (!s) throw Errors.notFound("Student");
    const visible = await this.visibleSections(tx, c);
    if (visible) {
      const year = await currentSession(tx, c.who.schoolId);
      const e = await tx.enrolment.findFirst({ where: { schoolId: c.who.schoolId, studentId: s.id, sessionId: year.id } });
      if (!e || !visible.includes(e.sectionId)) throw Errors.notFound("Student");
    }
    return s;
  }

  /** A section of the current year that can take students. */
  /**
   * A section of this year, or (with `ahead`) of next year once it is set up
   * before the year-end: a student joining next year is admitted into it
   * now. `ahead` in the answer says which.
   */
  private async openSection(tx: Tx, schoolId: string, sectionId: string, ahead = false) {
    if (!UUID.test(sectionId)) throw Errors.notFound("Section");
    const current = await currentSession(tx, schoolId);
    const s = await tx.section.findFirst({ where: { id: sectionId, schoolId }, include: { class: { include: { session: true } } } });
    if (!s) throw Errors.notFound("Section");
    const year = s.class.session;
    const next = ahead && year.status === "upcoming" && year.startsOn > current.startsOn;
    if (year.id !== current.id && !next) throw Errors.validation(`Pick a section of ${current.name}${ahead ? " or next year" : ""}.`);
    return { section: s, year, current, label: sectionLabel(s.class.name, s.name), ahead: next };
  }

  /** Next year's roll numbers are given when this year closes, in name order with everyone promoted. */
  private noRollAhead(rollNo: number | null | undefined, year: { name: string }, current: { name: string }) {
    if (rollNo)
      throw Errors.validation(`Roll numbers for ${year.name} are given when ${current.name} closes, in name order.`, [
        { path: "rollNo", message: "Given at the year-end." },
      ]);
  }

  private async rollNoFor(tx: Tx, schoolId: string, sectionId: string, wanted: number | null | undefined, exceptStudentId?: string) {
    if (wanted) {
      const taken = await tx.enrolment.findFirst({
        where: { schoolId, sectionId, rollNo: wanted, studentId: exceptStudentId ? { not: exceptStudentId } : undefined },
        include: { student: { select: { name: true } } },
      });
      if (taken) throw Errors.conflict("ROLL_TAKEN", `Roll number ${wanted} is ${taken.student.name}'s. Pick another, or leave it blank for the next one.`);
      return wanted;
    }
    const max = await tx.enrolment.aggregate({ where: { schoolId, sectionId }, _max: { rollNo: true } });
    return (max._max.rollNo ?? 0) + 1;
  }

  private async checkRoom(tx: Tx, schoolId: string, section: { id: string; capacity: number | null }, label: string) {
    if (!section.capacity) return;
    const n = await tx.enrolment.count({ where: { schoolId, sectionId: section.id, status: "studying" } });
    if (n >= section.capacity) throw sectionFull(label, section.capacity);
  }

  /* --------------------------------------------------------------- list */

  /** The year's enrolments a list or an export shows: the filters, and a teacher's own sections only. */
  private async listWhere(tx: Tx, c: SchoolCtx, q: Omit<Query, "cursor" | "limit">, ids?: string[]) {
    const schoolId = c.who.schoolId;
    const year = q.sessionId ? await tx.academicSession.findFirst({ where: { id: q.sessionId, schoolId } }) : await currentSession(tx, schoolId);
    if (!year) throw Errors.notFound("Academic year");
    const visible = await this.visibleSections(tx, c);
    const phones = can(c.who, "guardians.view");
    const text = q.q?.trim();
    const digits = text?.replace(/\D/g, "") ?? "";
    const where: Prisma.EnrolmentWhereInput = {
      schoolId,
      sessionId: year.id,
      sectionId: visible ? { in: visible.filter((s) => !q.sectionId || s === q.sectionId) } : q.sectionId,
      section: q.classId ? { classId: q.classId } : undefined,
      studentId: ids ? { in: ids } : undefined,
      student: {
        status: q.status === "all" ? undefined : q.status,
        admissionDate: q.admittedFrom ? { gte: dayDate(q.admittedFrom)! } : undefined,
        OR: text
          ? [
              { name: { contains: text, mode: "insensitive" } },
              { admissionNo: { contains: text, mode: "insensitive" } },
              ...(phones && digits.length >= 4 ? [{ guardians: { some: { user: { phone: { contains: digits } } } } }] : []),
            ]
          : undefined,
      },
    };
    return { year, where, phones };
  }

  list(c: SchoolCtx, q: Query): Promise<StudentPage> {
    return this.run(c, async (tx) => {
      const { where, phones } = await this.listWhere(tx, c, q);
      const offset = q.cursor ? Number(q.cursor) : 0;
      const [total, rows] = await Promise.all([
        tx.enrolment.count({ where }),
        tx.enrolment.findMany({
          where,
          include: {
            section: { select: { id: true, name: true, classId: true, class: { select: { name: true } } } },
            student: {
              include: {
                photo: { select: { key: true } },
                guardians: { where: { primary: true }, include: { user: { select: { name: true, phone: true } } } },
              },
            },
          },
          orderBy: [{ section: { class: { position: "asc" } } }, { section: { name: "asc" } }, { rollNo: "asc" }, { student: { name: "asc" } }],
          skip: offset,
          take: q.limit,
        }),
      ]);
      const items: StudentListItem[] = await Promise.all(
        rows.map(async (e) => {
          const g = e.student.guardians[0];
          return {
            id: e.student.id,
            admissionNo: e.student.admissionNo,
            name: e.student.name,
            gender: e.student.gender,
            dateOfBirth: isoDay(e.student.dateOfBirth),
            status: e.student.status,
            classId: e.section.classId,
            sectionId: e.section.id,
            classLabel: sectionLabel(e.section.class.name, e.section.name),
            rollNo: e.rollNo,
            photoUrl: await this.photoUrl(e.student.photo),
            guardian: g ? { name: g.user.name, relation: g.relation, phone: g.user.phone ? (phones ? g.user.phone : maskPhone(g.user.phone)) : null } : null,
          };
        }),
      );
      return { items, total, nextCursor: offset + rows.length < total ? String(offset + rows.length) : null };
    });
  }

  /**
   * The list as an Excel sheet: the same filters (or the students picked),
   * every page, with each parent's name and number. Numbers stay masked
   * without "See parents' phone numbers".
   */
  export(c: SchoolCtx, q: Omit<Query, "cursor" | "limit">, ids?: string[]) {
    return this.run(c, async (tx) => {
      const { year, where, phones } = await this.listWhere(tx, c, q, ids);
      const [school, rows] = await Promise.all([
        tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true } }),
        tx.enrolment.findMany({
          where,
          include: {
            section: { select: { name: true, class: { select: { name: true } } } },
            student: {
              include: { guardians: { include: { user: { select: { name: true, phone: true } } }, orderBy: [{ primary: "desc" }, { createdAt: "asc" }] } },
            },
          },
          orderBy: [{ section: { class: { position: "asc" } } }, { section: { name: "asc" } }, { rollNo: "asc" }, { student: { name: "asc" } }],
          take: 5000,
        }),
      ]);
      const phone = (p: string | null | undefined) => (p ? (phones ? p.replace(/^\+91/, "") : maskPhone(p)) : null);
      const parent = (gs: (typeof rows)[number]["student"]["guardians"], relation: string) => gs.find((g) => g.relation === relation);
      const data = await listWorkbook({
        sheet: `Students ${year.name}`,
        school: school.name,
        columns: [
          { header: "Admission no.", width: 15 },
          { header: "Name", width: 26 },
          { header: "Class", width: 10 },
          { header: "Roll no.", width: 9 },
          { header: "Gender", width: 9 },
          { header: "Date of birth", width: 14, type: "date" },
          { header: "Status", width: 11 },
          { header: "Father", width: 22 },
          { header: "Father's mobile", width: 16 },
          { header: "Mother", width: 22 },
          { header: "Mother's mobile", width: 16 },
          { header: "Guardian", width: 22 },
          { header: "Guardian's mobile", width: 17 },
          { header: "Blood group", width: 12 },
          { header: "Category", width: 11 },
          { header: "Address", width: 40 },
          { header: "Admission date", width: 15, type: "date" },
        ],
        rows: rows.map((e) => {
          const st = e.student;
          const [f, m, g] = ["father", "mother", "guardian"].map((r) => parent(st.guardians, r));
          return [
            st.admissionNo,
            st.name,
            sectionLabel(e.section.class.name, e.section.name),
            e.rollNo,
            st.gender ? GENDER_LABEL[st.gender] : null,
            isoDay(st.dateOfBirth),
            STUDENT_STATUS_LABEL[st.status],
            f?.user.name ?? null,
            phone(f?.user.phone),
            m?.user.name ?? null,
            phone(m?.user.phone),
            g?.user.name ?? null,
            phone(g?.user.phone),
            st.bloodGroup,
            st.category,
            st.address,
            isoDay(st.admissionDate),
          ];
        }),
        note: rows.length === 5000 ? "The first 5,000 students; narrow the filters for the rest." : undefined,
      });
      return { data, fileName: `Students ${year.name}${ids ? " (picked)" : ""}.xlsx`, count: rows.length };
    });
  }

  /* ------------------------------------------------------------- detail */

  get(c: SchoolCtx, id: string): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const s = await this.findStudent(tx, c, id);
      return this.detail(tx, c, s.id);
    });
  }

  private async detail(tx: Tx, c: SchoolCtx, id: string): Promise<StudentDetail> {
    const schoolId = c.who.schoolId;
    const s = await tx.student.findFirstOrThrow({
      where: { id, schoolId },
      include: {
        photo: { select: { key: true } },
        enrolments: { include: { session: true, section: { include: { class: { select: { name: true } } } } } },
        guardians: {
          include: { user: { select: { id: true, name: true, phone: true, lastLoginAt: true } } },
          orderBy: [{ primary: "desc" }, { createdAt: "asc" }],
        },
        documents: { include: { file: true }, where: { file: { deletedAt: null } }, orderBy: { createdAt: "desc" } },
      },
    });
    const year = await currentSession(tx, schoolId);
    const enrolments: EnrolmentView[] = s.enrolments
      .sort((a, b) => b.session.startsOn.getTime() - a.session.startsOn.getTime())
      .map((e) => ({
        sessionId: e.sessionId,
        year: e.session.name,
        classId: e.section.classId,
        sectionId: e.sectionId,
        classLabel: sectionLabel(e.section.class.name, e.section.name),
        rollNo: e.rollNo,
        status: e.status,
      }));
    const now = enrolments.find((e) => e.sessionId === year.id) ?? null;
    const ahead = now ? null : s.enrolments.find((e) => e.session.status === "upcoming");
    const phones = can(c.who, "guardians.view");
    // each guardian's other children here, for "also parent of…"
    const siblings = await tx.studentGuardian.findMany({
      where: { schoolId, userId: { in: s.guardians.map((g) => g.userId) }, studentId: { not: s.id } },
      include: { student: { select: { id: true, name: true } } },
    });
    const labels = await currentClassLabels(
      tx,
      schoolId,
      siblings.map((x) => x.studentId),
    );
    const guardians: GuardianView[] = s.guardians.map((g) => ({
      id: g.id,
      userId: g.userId,
      name: g.user.name,
      relation: g.relation,
      primary: g.primary,
      phone: g.user.phone ? (phones ? g.user.phone : maskPhone(g.user.phone)) : null,
      phoneMasked: !phones,
      signedIn: Boolean(g.user.lastLoginAt),
      otherChildren: siblings
        .filter((x) => x.userId === g.userId)
        .map((x) => ({ studentId: x.student.id, name: x.student.name, classLabel: labels.get(x.studentId) ?? null })),
    }));
    const appSignIn = await signInState(tx, schoolId, s.admissionNo);
    const primary = guardians.find((g) => g.primary) ?? null;
    return {
      id: s.id,
      admissionNo: s.admissionNo,
      name: s.name,
      gender: s.gender,
      dateOfBirth: isoDay(s.dateOfBirth),
      status: s.status,
      classId: now?.classId ?? null,
      sectionId: now?.sectionId ?? null,
      classLabel: now?.classLabel ?? null,
      rollNo: now?.rollNo ?? null,
      photoUrl: await this.photoUrl(s.photo),
      guardian: primary ? { name: primary.name, relation: primary.relation, phone: primary.phone } : null,
      admissionDate: isoDay(s.admissionDate),
      bloodGroup: s.bloodGroup,
      category: s.category,
      religion: s.religion,
      motherTongue: s.motherTongue,
      address: s.address,
      previousSchool: s.previousSchool,
      leftOn: isoDay(s.leftOn),
      leftReason: s.leftReason,
      parentsSeeUntil: leftWindow(s, await leaverRule(tx, schoolId))?.until ?? null,
      enrolments,
      joining: ahead ? { year: ahead.session.name, classLabel: sectionLabel(ahead.section.class.name, ahead.section.name) } : null,
      guardians,
      // admission papers (birth certificate, Aadhaar…) are for the office, not every teacher
      documents: (can(c.who, "students.manage") ? s.documents : []).map((d) => ({
        id: d.id,
        kind: d.kind,
        label: d.label,
        fileName: d.file.name,
        contentType: d.file.contentType,
        size: d.file.size,
        createdAt: d.createdAt.toISOString(),
      })),
      hasLogin: appSignIn === "on",
      appSignIn,
      createdAt: s.createdAt.toISOString(),
    };
  }

  /* ----------------------------------------------------------- admission */

  admit(c: SchoolCtx, input: Admission): Promise<StudentDetail> {
    return this.run(c, async (tx) => this.detail(tx, c, (await this.admitIn(tx, c, input)).id));
  }

  /**
   * Admit one student inside the caller's school transaction (the form, and
   * each row of an Excel import). Returns the new student and how many
   * guardian accounts were made for them.
   */
  async admitIn(tx: Tx, c: SchoolCtx, input: Admission, opts: { audit?: boolean } = {}) {
    const schoolId = c.who.schoolId;
    const { section, year, current, label, ahead } = await this.openSection(tx, schoolId, input.sectionId, true);
    if (year.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${year.name} is closed.`);
    if (ahead) this.noRollAhead(input.rollNo, year, current);
    await this.checkRoom(tx, schoolId, section, label);
    const phones = input.guardians.map((g) => g.phone);
    if (new Set(phones).size !== phones.length) throw Errors.validation("Two guardians have the same mobile number.");
    let admissionNo = input.admissionNo;
    if (admissionNo) {
      const clash = await tx.student.findFirst({ where: { schoolId, admissionNo }, select: { name: true } });
      if (clash) throw Errors.conflict("ADMISSION_NO_TAKEN", `Admission number ${admissionNo} is ${clash.name}'s.`);
    } else admissionNo = await nextAdmissionNo(tx, schoolId, year.startsOn.toISOString().slice(0, 4));
    const rollNo = ahead ? null : await this.rollNoFor(tx, schoolId, section.id, input.rollNo);
    const s = await tx.student.create({
      data: {
        schoolId,
        admissionNo,
        name: input.name,
        gender: input.gender ?? null,
        dateOfBirth: dayDate(input.dateOfBirth),
        admissionDate: dayDate(input.admissionDate ?? todayIn((await tx.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone)),
        bloodGroup: input.bloodGroup ?? null,
        category: input.category ?? null,
        religion: input.religion ?? null,
        motherTongue: input.motherTongue ?? null,
        address: input.address ?? null,
        previousSchool: input.previousSchool ?? null,
      },
    });
    await tx.enrolment.create({ data: { schoolId, studentId: s.id, sessionId: year.id, sectionId: section.id, rollNo } });
    const added: string[] = [];
    let newAccounts = 0;
    for (const [i, g] of input.guardians.entries()) {
      const r = await linkGuardian(tx, c, s, { ...g, primary: g.primary ?? (i === 0 && !input.guardians.some((x) => x.primary)) }, { audit: false });
      added.push(`${r.user.name} (${g.relation})`);
      if (!r.existingPerson) newAccounts++;
    }
    if (opts.audit !== false) {
      await auditBy(tx, c, {
        action: "student.admit",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        after: { admissionNo, class: label, rollNo, guardians: added, ...(ahead ? { year: year.name } : {}) },
      });
    }
    return { id: s.id, name: s.name, admissionNo, sectionId: section.id, newAccounts };
  }

  update(c: SchoolCtx, id: string, input: UpdateStudent & { admissionNo?: string }): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const data: Record<string, unknown> = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      if (input.admissionNo && input.admissionNo !== s.admissionNo) {
        const clash = await tx.student.findFirst({ where: { schoolId, admissionNo: input.admissionNo, id: { not: s.id } }, select: { name: true } });
        if (clash) throw Errors.conflict("ADMISSION_NO_TAKEN", `Admission number ${input.admissionNo} is ${clash.name}'s.`);
        data.admissionNo = input.admissionNo;
        before.admissionNo = s.admissionNo;
        after.admissionNo = input.admissionNo;
        // the student's own sign-in uses the admission number
        await tx.studentLogin.updateMany({ where: { schoolId, admissionNo: s.admissionNo }, data: { admissionNo: input.admissionNo } });
      }
      for (const k of PROFILE_KEYS) {
        const v = (input as Record<string, unknown>)[k];
        if (v === undefined) continue;
        const isDate = k === "dateOfBirth" || k === "admissionDate";
        const old = isDate ? isoDay(s[k] as Date | null) : s[k];
        if (v === old) continue;
        data[k] = isDate ? dayDate(v as string | null) : v;
        before[k] = old;
        after[k] = v;
      }
      if (Object.keys(data).length) {
        await tx.student.update({ where: { id: s.id }, data });
        await auditBy(tx, c, { action: "student.update", entity: "student", entityId: s.id, subject: (data.name as string) ?? s.name, before, after });
      }
      return this.detail(tx, c, s.id);
    });
  }

  /**
   * Into another section of the current year (a new roll number there unless
   * one is given). A student joining next year moves between next year's
   * sections, or into this year to start now (their place next year then
   * goes: it is decided at the year-end like everyone's).
   */
  move(c: SchoolCtx, id: string, input: MoveStudent): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      if (s.status !== "active") throw Errors.validation(`${s.name} has left. Re-admit them first.`);
      const { section, year, current, label, ahead } = await this.openSection(tx, schoolId, input.sectionId, true);
      const thisYear = await tx.enrolment.findFirst({ where: { schoolId, studentId: s.id, sessionId: current.id } });
      if (ahead) {
        if (thisYear) throw Errors.validation(`${s.name} is studying in ${current.name}. Their class in ${year.name} is decided in Year-end promotion.`);
        this.noRollAhead(input.rollNo, year, current);
      }
      const e = await tx.enrolment.findFirst({ where: { schoolId, studentId: s.id, sessionId: year.id }, include: { section: { include: { class: true } } } });
      if (e && e.sectionId === section.id && (!input.rollNo || input.rollNo === e.rollNo)) return this.detail(tx, c, s.id);
      if (!e || e.sectionId !== section.id) await this.checkRoom(tx, schoolId, section, label);
      const rollNo = ahead
        ? null
        : e?.sectionId === section.id && !input.rollNo
          ? e.rollNo
          : await this.rollNoFor(tx, schoolId, section.id, input.rollNo, s.id);
      // joining this year after all: next year's place is decided at the year-end
      const leaving =
        !ahead && !thisYear
          ? await tx.enrolment.findFirst({
              where: { schoolId, studentId: s.id, session: { status: "upcoming" } },
              include: { section: { include: { class: true } } },
            })
          : null;
      if (leaving) await tx.enrolment.delete({ where: { id: leaving.id } });
      const was = e ?? leaving;
      if (e) await tx.enrolment.update({ where: { id: e.id }, data: { sectionId: section.id, rollNo } });
      else await tx.enrolment.create({ data: { schoolId, studentId: s.id, sessionId: year.id, sectionId: section.id, rollNo } });
      await auditBy(tx, c, {
        action: "student.move",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        before: was ? { class: sectionLabel(was.section.class.name, was.section.name), rollNo: was.rollNo } : null,
        after: { class: label, rollNo, ...(ahead ? { year: year.name } : {}) },
      });
      return this.detail(tx, c, s.id);
    });
  }

  /** Left the school (with the date and why), or back again. A TC is issued from Certificates. */
  setStatus(c: SchoolCtx, id: string, input: SetStudentStatus): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const year = await currentSession(tx, schoolId);
      const e = await tx.enrolment.findFirst({ where: { schoolId, studentId: s.id, sessionId: year.id }, include: { section: { include: { class: true } } } });
      if (input.status === "left") {
        if (s.status !== "active") throw Errors.validation(`${s.name} has already left.`);
        await tx.student.update({ where: { id: s.id }, data: { status: "left", leftOn: dayDate(input.leftOn), leftReason: input.reason } });
        if (e) await tx.enrolment.update({ where: { id: e.id }, data: { status: "left" } });
        // a place already made for next year (year rollover) goes too
        await tx.enrolment.deleteMany({ where: { schoolId, studentId: s.id, session: { status: "upcoming" } } });
        await switchOffSignIn(tx, schoolId, s.admissionNo, "student_left");
      } else {
        if (s.status === "active") return this.detail(tx, c, s.id);
        if (e) await this.checkRoom(tx, schoolId, e.section, sectionLabel(e.section.class.name, e.section.name));
        await tx.student.update({ where: { id: s.id }, data: { status: "active", leftOn: null, leftReason: null } });
        if (e) await tx.enrolment.update({ where: { id: e.id }, data: { status: "studying" } });
      }
      const guardians = await tx.studentGuardian.findMany({ where: { schoolId, studentId: s.id }, select: { userId: true } });
      for (const g of guardians) await syncParentAccess(tx, schoolId, g.userId);
      await auditBy(tx, c, {
        action: "student.status",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        before: { status: s.status },
        after: input.status === "left" ? { status: "left", leftOn: input.leftOn, reason: input.reason } : { status: "active" },
      });
      return this.detail(tx, c, s.id);
    });
  }

  /* ------------------------------------------------------- app sign-in */

  /** The student's own app sign-in: given, or a new password (shown once). */
  giveSignIn(c: SchoolCtx, id: string): Promise<StudentAppSignIn> {
    return this.run(c, async (tx) => giveSignIn(tx, c, await this.findStudent(tx, c, id)));
  }

  /** Switch the student's own sign-in off (their parents' access is unchanged). */
  switchOffSignIn(c: SchoolCtx, id: string): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const s = await this.findStudent(tx, c, id);
      if (!(await switchOffSignIn(tx, c.who.schoolId, s.admissionNo, "switched_off_by_school"))) {
        throw Errors.validation(`${s.name} has no app sign-in switched on.`);
      }
      await auditBy(tx, c, { action: "student.sign_in_off", entity: "student", entityId: s.id, subject: s.name, after: { admissionNo: s.admissionNo } });
      return this.detail(tx, c, s.id);
    });
  }

  /* ----------------------------------------------------------- guardians */

  lookup(c: SchoolCtx, phone: string): Promise<GuardianLookup> {
    return this.run(c, (tx) => lookupGuardian(tx, c.who.schoolId, phone));
  }

  addGuardian(c: SchoolCtx, id: string, input: Omit<GuardianInput, "phone"> & { phone: string }): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const s = await this.findStudent(tx, c, id);
      await linkGuardian(tx, c, s, input);
      return this.detail(tx, c, s.id);
    });
  }

  private async findLink(tx: Tx, schoolId: string, studentId: string, linkId: string) {
    if (!UUID.test(linkId)) throw Errors.notFound("Guardian");
    const g = await tx.studentGuardian.findFirst({ where: { id: linkId, schoolId, studentId }, include: { user: { select: { name: true } } } });
    if (!g) throw Errors.notFound("Guardian");
    return g;
  }

  updateGuardian(c: SchoolCtx, id: string, linkId: string, input: UpdateGuardian): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const g = await this.findLink(tx, schoolId, s.id, linkId);
      if (input.primary && !g.primary) await tx.studentGuardian.updateMany({ where: { schoolId, studentId: s.id, primary: true }, data: { primary: false } });
      await tx.studentGuardian.update({ where: { id: g.id }, data: { relation: input.relation, primary: input.primary ? true : undefined } });
      await auditBy(tx, c, {
        action: "guardian.update",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        before: { guardian: g.user.name, relation: g.relation, primary: g.primary },
        after: { guardian: g.user.name, relation: input.relation ?? g.relation, primary: input.primary ?? g.primary },
      });
      return this.detail(tx, c, s.id);
    });
  }

  removeGuardian(c: SchoolCtx, id: string, linkId: string): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const g = await this.findLink(tx, schoolId, s.id, linkId);
      const others = await tx.studentGuardian.findMany({ where: { schoolId, studentId: s.id, id: { not: g.id } }, orderBy: { createdAt: "asc" } });
      if (!others.length) throw Errors.validation(`${g.user.name} is ${s.name}'s only guardian. Add another before removing them.`);
      await tx.studentGuardian.delete({ where: { id: g.id } });
      if (g.primary) await tx.studentGuardian.update({ where: { id: others[0]!.id }, data: { primary: true } });
      await syncParentAccess(tx, schoolId, g.userId);
      await auditBy(tx, c, {
        action: "guardian.remove",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        before: { guardian: g.user.name, relation: g.relation },
      });
      return this.detail(tx, c, s.id);
    });
  }

  /* ------------------------------------------------- photo and documents */

  setPhoto(c: SchoolCtx, id: string, input: AttachFile): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const file = await this.files.confirmUpload(tx, schoolId, { purpose: "student-photo", ...input, uploadedBy: c.who.userId, replacesId: s.photoFileId });
      if (s.photoFileId) await tx.file.update({ where: { id: s.photoFileId }, data: { deletedAt: new Date() } });
      await tx.student.update({ where: { id: s.id }, data: { photoFileId: file.id } });
      await auditBy(tx, c, {
        action: "student.photo",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        before: { photo: Boolean(s.photoFileId) },
        after: { photo: true },
      });
      return this.detail(tx, c, s.id);
    });
  }

  removePhoto(c: SchoolCtx, id: string): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const s = await this.findStudent(tx, c, id);
      if (!s.photoFileId) return this.detail(tx, c, s.id);
      await tx.student.update({ where: { id: s.id }, data: { photoFileId: null } });
      await tx.file.update({ where: { id: s.photoFileId }, data: { deletedAt: new Date() } });
      await auditBy(tx, c, { action: "student.photo", entity: "student", entityId: s.id, subject: s.name, before: { photo: true }, after: { photo: false } });
      return this.detail(tx, c, s.id);
    });
  }

  addDocument(c: SchoolCtx, id: string, input: AddDocument & { label?: string | null }): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const { kind, label, ...f } = input;
      const file = await this.files.confirmUpload(tx, schoolId, { purpose: "student-document", ...f, uploadedBy: c.who.userId });
      const d = await tx.studentDocument.create({ data: { schoolId, studentId: s.id, fileId: file.id, kind, label: label ?? null } });
      await auditBy(tx, c, {
        action: "student.document_add",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        after: { document: d.id, kind, file: file.name },
      });
      return this.detail(tx, c, s.id);
    });
  }

  private async findDocument(tx: Tx, schoolId: string, studentId: string, docId: string) {
    if (!UUID.test(docId)) throw Errors.notFound("Document");
    const d = await tx.studentDocument.findFirst({ where: { id: docId, schoolId, studentId, file: { deletedAt: null } }, include: { file: true } });
    if (!d) throw Errors.notFound("Document");
    return d;
  }

  removeDocument(c: SchoolCtx, id: string, docId: string): Promise<StudentDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findStudent(tx, c, id);
      const d = await this.findDocument(tx, schoolId, s.id, docId);
      // the file is kept (marked removed) so the audit trail still points at something
      await tx.file.update({ where: { id: d.fileId }, data: { deletedAt: new Date() } });
      await auditBy(tx, c, {
        action: "student.document_remove",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        before: { document: d.id, kind: d.kind, file: d.file.name },
      });
      return this.detail(tx, c, s.id);
    });
  }

  /** A short-lived link to open one of the student's documents. */
  documentUrl(c: SchoolCtx, id: string, docId: string): Promise<{ url: string }> {
    return this.run(c, async (tx) => {
      const s = await this.findStudent(tx, c, id);
      const d = await this.findDocument(tx, c.who.schoolId, s.id, docId);
      return { url: await this.files.downloadUrl(tx, c.who.schoolId, d.fileId, { inline: true }) };
    });
  }
}
