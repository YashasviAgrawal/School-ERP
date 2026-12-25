import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { type ParentApp, type ParentChild, type ParentCounts, type ParentDetail, type ParentListItem, type ParentPage, type OtpSent } from "@erp/contracts";
import { Prisma } from "@erp/db";
import { can, scopeOf } from "../auth/access";
import { AuthService } from "../auth/auth.service";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { assignedSectionIds, currentSession } from "../academics/academics.service";
import { listWorkbook } from "./excel";
import { currentClassLabels } from "./guardians";

type Query = { q?: string; app: "all" | ParentApp; cursor?: string; limit: number };
type Membership = { id: string; status: string; lastSeenAt: Date | null };

/**
 * Students > Parents: one row per person who is a parent or guardian of a
 * student here, with their children and how they use the app. A teacher
 * whose grant is for their own sections sees the parents of those students
 * only. The school can change a parent's mobile number, confirmed by a code
 * to the new number, which ends their sign-ins here.
 */
@Injectable()
export class ParentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /** The students whose parents this member may see: all, or this year's in their own sections. */
  private async studentScope(tx: Tx, c: SchoolCtx): Promise<Prisma.StudentWhereInput> {
    const own = (scopeOf(c.who, "guardians.view") === "assigned" || scopeOf(c.who, "students.view") === "assigned") && !can(c.who, "students.manage");
    if (!own) return {};
    const sections = await assignedSectionIds(tx, c.who.schoolId, c.who.membershipId);
    const year = await currentSession(tx, c.who.schoolId);
    return { enrolments: { some: { schoolId: c.who.schoolId, sessionId: year.id, sectionId: { in: sections } } } };
  }

  private parentMembership(schoolId: string, extra: Prisma.MembershipWhereInput = {}): Prisma.MembershipWhereInput {
    return { schoolId, role: { key: "parent" }, ...extra };
  }

  private appWhere(schoolId: string, app: Query["app"]): Prisma.UserWhereInput {
    if (app === "using") return { memberships: { some: this.parentMembership(schoolId, { status: "active", lastSeenAt: { not: null } }) } };
    if (app === "never") return { memberships: { some: this.parentMembership(schoolId, { status: "active", lastSeenAt: null }) } };
    if (app === "closed") return { NOT: { memberships: { some: this.parentMembership(schoolId, { status: "active" }) } } };
    return {};
  }

  private searchWhere(schoolId: string, student: Prisma.StudentWhereInput, q?: string): Prisma.UserWhereInput {
    const text = q?.trim();
    const linked: Prisma.UserWhereInput = { guardianOf: { some: { schoolId, student } } };
    if (!text) return linked;
    const digits = text.replace(/\D/g, "");
    return {
      AND: [
        linked,
        {
          OR: [
            { name: { contains: text, mode: "insensitive" } },
            ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
            {
              guardianOf: {
                some: {
                  schoolId,
                  AND: [
                    { student },
                    { student: { OR: [{ name: { contains: text, mode: "insensitive" } }, { admissionNo: { contains: text, mode: "insensitive" } }] } },
                  ],
                },
              },
            },
          ],
        },
      ],
    };
  }

  private appOf(m: Membership | undefined): ParentApp {
    if (!m || m.status !== "active") return "closed";
    return m.lastSeenAt ? "using" : "never";
  }

  /** Each person's children here (in scope), with this year's class. */
  private async children(tx: Tx, schoolId: string, userIds: string[], student: Prisma.StudentWhereInput) {
    const links = await tx.studentGuardian.findMany({
      where: { schoolId, userId: { in: userIds }, student },
      include: { student: { select: { id: true, name: true, admissionNo: true, status: true } } },
      orderBy: { student: { name: "asc" } },
    });
    const labels = await currentClassLabels(
      tx,
      schoolId,
      links.map((l) => l.studentId),
    );
    const byUser = new Map<string, ParentChild[]>();
    for (const l of links) {
      const list = byUser.get(l.userId) ?? [];
      list.push({
        studentId: l.student.id,
        name: l.student.name,
        admissionNo: l.student.admissionNo,
        classLabel: labels.get(l.studentId) ?? null,
        status: l.student.status,
        relation: l.relation,
        primary: l.primary,
      });
      byUser.set(l.userId, list);
    }
    return byUser;
  }

  private async memberships(tx: Tx, schoolId: string, userIds: string[]) {
    const rows = await tx.membership.findMany({
      where: this.parentMembership(schoolId, { userId: { in: userIds } }),
      select: { id: true, userId: true, status: true, lastSeenAt: true },
    });
    return new Map(rows.map((m) => [m.userId, m]));
  }

  list(c: SchoolCtx, q: Query): Promise<ParentPage> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const student = await this.studentScope(tx, c);
      const base = this.searchWhere(schoolId, student, q.q);
      const where: Prisma.UserWhereInput = { AND: [base, this.appWhere(schoolId, q.app)] };
      const offset = q.cursor ? Number(q.cursor) : 0;
      const count = (app: Query["app"]) => tx.user.count({ where: { AND: [base, this.appWhere(schoolId, app)] } });
      const [rows, all, using, never, closed] = await Promise.all([
        tx.user.findMany({ where, select: { id: true, name: true, phone: true }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: offset, take: q.limit + 1 }),
        count("all"),
        count("using"),
        count("never"),
        count("closed"),
      ]);
      const page = rows.slice(0, q.limit);
      const ids = page.map((u) => u.id);
      const [kids, ms] = await Promise.all([this.children(tx, schoolId, ids, student), this.memberships(tx, schoolId, ids)]);
      const counts: ParentCounts = { all, using, never, closed };
      const items: ParentListItem[] = page.map((u) => {
        const m = ms.get(u.id);
        return {
          userId: u.id,
          name: u.name,
          phone: u.phone,
          app: this.appOf(m),
          lastSeenAt: m?.lastSeenAt?.toISOString() ?? null,
          children: kids.get(u.id) ?? [],
        };
      });
      return { items, total: counts[q.app], nextCursor: rows.length > q.limit ? String(offset + q.limit) : null, counts };
    });
  }

  /** The list as an Excel sheet: the same search and filter, every page (up to 5,000), with each parent's children. */
  async export(c: SchoolCtx, q: Omit<Query, "cursor" | "limit">) {
    const page = await this.list(c, { ...q, limit: 5000 });
    const school = await this.run(c, (tx) => tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }));
    const APP: Record<ParentApp, string> = { using: "Uses the app", never: "Not signed in yet", closed: "Access closed" };
    const RELATION: Record<string, string> = { father: "father", mother: "mother", guardian: "guardian" };
    const data = await listWorkbook({
      sheet: "Parents",
      school: school.name,
      timeZone: school.timezone,
      columns: [
        { header: "Name", width: 24 },
        { header: "Mobile", width: 14 },
        { header: "App", width: 18 },
        { header: "Last in the app", width: 18, type: "datetime" },
        { header: "Children", width: 44 },
        { header: "Admission no.", width: 24 },
      ],
      rows: page.items.map((p) => [
        p.name,
        p.phone?.replace(/^\+91/, "") ?? null,
        APP[p.app],
        p.lastSeenAt,
        p.children.map((k) => `${k.name} (${[k.classLabel ?? "left", RELATION[k.relation] ?? k.relation].join(", ")})`).join("; "),
        p.children.map((k) => k.admissionNo).join(", "),
      ]),
      note: `${page.items.length} ${page.items.length === 1 ? "parent" : "parents"}${q.app !== "all" ? ` (${APP[q.app].toLowerCase()})` : ""}${q.q ? `, matching "${q.q}"` : ""}.`,
    });
    return { data, fileName: "Parents.xlsx" };
  }

  private async detailIn(tx: Tx, c: SchoolCtx, userId: string): Promise<ParentDetail & { membershipId: string | null }> {
    if (!UUID.test(userId)) throw Errors.notFound("Parent");
    const schoolId = c.who.schoolId;
    const student = await this.studentScope(tx, c);
    const u = await tx.user.findFirst({
      where: { id: userId, guardianOf: { some: { schoolId, student } } },
      select: { id: true, name: true, phone: true, email: true },
    });
    if (!u) throw Errors.notFound("Parent");
    const [kids, ms] = await Promise.all([this.children(tx, schoolId, [u.id], student), this.memberships(tx, schoolId, [u.id])]);
    const m = ms.get(u.id);
    const devices = m
      ? await tx.refreshToken.count({ where: { schoolId, userId: u.id, membershipId: m.id, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } } })
      : 0;
    const elsewhere = await this.db.user(u.id, (t) => t.membership.count({ where: { userId: u.id, schoolId: { not: schoolId } } }));
    return {
      userId: u.id,
      name: u.name,
      phone: u.phone,
      email: u.email,
      app: this.appOf(m),
      lastSeenAt: m?.lastSeenAt?.toISOString() ?? null,
      children: kids.get(u.id) ?? [],
      devices,
      otherSchools: elsewhere > 0,
      membershipId: m?.id ?? null,
    };
  }

  async detail(c: SchoolCtx, userId: string): Promise<ParentDetail> {
    const { membershipId: _m, ...d } = await this.run(c, (tx) => this.detailIn(tx, c, userId));
    return d;
  }

  /** Who may get this number: a parent of this school alone, and a number nobody else has. */
  private async changeable(c: SchoolCtx, userId: string, phone: string) {
    const p = await this.run(c, (tx) => this.detailIn(tx, c, userId));
    if (p.otherSchools) {
      throw new AppError(
        "USES_ANOTHER_SCHOOL",
        `${p.name} also uses another school with this number, so it can't be changed from here. Add the new number to the child as a second parent, or ask support to help.`,
        HttpStatus.CONFLICT,
      );
    }
    if (p.phone === phone) throw Errors.validation("That is already their number.");
    const taken = await this.db.platform((tx) => tx.user.findUnique({ where: { phone }, select: { id: true } }));
    if (taken && taken.id !== userId) throw this.taken();
    return p;
  }

  private taken() {
    return new AppError(
      "PHONE_TAKEN",
      "This number already belongs to another account. If it is the other parent's, add it to the child as a second parent instead.",
      HttpStatus.CONFLICT,
    );
  }

  /** A code to the new number; the parent reads it out to the office. */
  async numberCode(c: SchoolCtx, userId: string, phone: string): Promise<OtpSent> {
    await this.changeable(c, userId, phone);
    return this.auth.sendNumberCode(phone);
  }

  /** The new number, once its code is right: their sign-ins here end, and they sign in again with it. */
  async changeNumber(c: SchoolCtx, userId: string, input: { phone: string; code: string }): Promise<ParentDetail> {
    const before = await this.changeable(c, userId, input.phone);
    await this.auth.checkNumberCode(input.phone, input.code);
    try {
      await this.run(c, async (tx) => {
        await tx.user.update({ where: { id: userId }, data: { phone: input.phone } });
        const devices = await this.endSignIns(tx, { schoolId: c.who.schoolId, userId }, "phone_changed");
        await auditBy(tx, c, {
          action: "guardian.phone",
          entity: "user",
          entityId: userId,
          subject: before.name,
          before: { phoneEnding: before.phone?.slice(-4) ?? null },
          after: { phoneEnding: input.phone.slice(-4), devices },
        });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw this.taken();
      throw e;
    }
    return this.detail(c, userId);
  }

  /** Ends these sign-ins; the answer is how many phones were signed in (as the parent's page counts them). */
  private async endSignIns(tx: Tx, where: Prisma.RefreshTokenWhereInput, reason: string) {
    const now = new Date();
    const live = await tx.refreshToken.count({ where: { ...where, revokedAt: null, rotatedAt: null, expiresAt: { gt: now } } });
    await tx.refreshToken.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: now, revokedReason: reason } });
    return live;
  }

  /** A lost phone: the parent's app sign-ins here end. */
  async signOut(c: SchoolCtx, userId: string): Promise<ParentDetail> {
    await this.run(c, async (tx) => {
      const p = await this.detailIn(tx, c, userId);
      const devices = p.membershipId ? await this.endSignIns(tx, { schoolId: c.who.schoolId, userId, membershipId: p.membershipId }, "signed_out_by_admin") : 0;
      await auditBy(tx, c, { action: "guardian.sign_out", entity: "user", entityId: userId, subject: p.name, after: { devices } });
    });
    return this.detail(c, userId);
  }
}
