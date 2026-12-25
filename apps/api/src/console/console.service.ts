import { Inject, Injectable } from "@nestjs/common";
import {
  type ChecklistItem,
  type CreatedSchool,
  type IssuedCredentials,
  type LogoConfirm,
  type LogoUpload,
  type SchoolBrief,
  type UploadTicket,
  type PlanChange,
  type PlanLimits,
  type PlanView,
  type PlatformOverview,
  type PlatformSchool,
  type PlatformSchoolDetail,
  type PlatformVisitPage,
  type SchoolAddress,
  type SchoolAdmin,
  type SchoolCounts,
  type SchoolFees,
  type SchoolPerson,
  type SchoolStatus,
  type SignedOutEveryone,
  type SupportView,
  STATUS_MOVES,
  SCHOOL_STATUS_LABEL,
  customModules,
  inPlan,
  permissionInfo,
  schoolModules,
  readSchoolContact,
} from "@erp/contracts";
import { Prisma, audit, ensureCurrentSession, ensureDefaultRoles, hashPassword } from "@erp/db";
import { AppError, Errors } from "../common/errors";
import { env } from "../config/env";
import type { PlatformAccess } from "../auth/access";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { temporaryPassword } from "./temp-password";
import { uuidv7 } from "./uuid";
import type { Visit } from "./visit.guard";
import { brandJson, logoUrl, readBrand } from "../platform/brand";
import { FilesService } from "../files/files.service";
import { FILE_STORE, type FileStore } from "../files/store";
import { SignInLimits } from "../auth/limits";

/** The current year's classes and sections, for the set-up checklist. */
type YearCounts = { year: string; classes: number; sections: number; fee_plans: number };

/** The console user acting, and where the request came from (for the logs). */
export type Actor = { who: PlatformAccess; ip: string | null; requestId: string | null };

type SchoolRow = Prisma.SchoolGetPayload<{ include: { plan: { include: { modules: true } } } }>;

const EMPTY_COUNTS: SchoolCounts = { staff: 0, students: 0, parents: 0, activeLast7Days: 0 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const brandOf = (s: { brand: unknown }) => readBrand(s.brand);

/** The modules the school uses: picked by hand for it, or else its plan's. */
const modulesOf = (s: SchoolRow) => schoolModules(s.customModules, s.plan?.modules.map((m) => m.module) ?? []);

const limitsOf = (v: unknown): PlanLimits => {
  const l = (v ?? {}) as Record<string, unknown>;
  return {
    students: typeof l.students === "number" ? l.students : undefined,
    smsPerMonth: typeof l.smsPerMonth === "number" ? l.smsPerMonth : undefined,
  };
};

/** A Prisma unique-key clash on these columns, as a sentence. */
function uniqueClash(e: unknown): AppError | null {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return null;
  const target = JSON.stringify(e.meta ?? {});
  if (target.includes("code")) return Errors.conflict("CODE_TAKEN", "Another school already uses that code.");
  if (target.includes("slug")) return Errors.conflict("SLUG_TAKEN", "Another school already uses that admin address.");
  if (target.includes("custom_domain") || target.includes("customDomain")) return Errors.conflict("DOMAIN_TAKEN", "Another school already uses that domain.");
  if (target.includes("email")) return Errors.conflict("EMAIL_TAKEN", "Someone already uses that email.");
  return Errors.conflict("ALREADY_EXISTS", "That already exists.");
}

/**
 * The platform console's work: schools, plans, first admins, support access
 * and all-schools reports. School-owned rows are only ever touched inside
 * db.school(id) for the school named in the path, and every such access
 * leaves a row in that school's platform_access_log (Lock 1). Counts across
 * schools come from the read-only report role.
 */
@Injectable()
export class ConsoleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    private readonly files: FilesService,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly limits: SignInLimits,
  ) {}

  /* ------------------------------------------------------------ reads */

  adminUrl(slug: string) {
    return env().ADMIN_URL_PATTERN.replace("{slug}", slug);
  }

  /** People and recent activity per school, from the report role. */
  async counts(schoolIds?: string[]): Promise<Map<string, SchoolCounts>> {
    const filter = schoolIds ? "where m.school_id = any($1::uuid[])" : "";
    const params = schoolIds ? [schoolIds] : [];
    const people = await this.report.query<{ school_id: string; staff: number; parents: number }>(
      `select m.school_id,
              count(*) filter (where r.audience = 'staff')::int as staff,
              count(*) filter (where r.audience = 'parent')::int as parents
         from memberships m
         join roles r on r.school_id = m.school_id and r.id = m.role_id
        ${filter} ${filter ? "and" : "where"} m.status = 'active'
        group by m.school_id`,
      params,
    );
    const active = await this.report.query<{ school_id: string; n: number }>(
      `select t.school_id, count(distinct t.user_id)::int as n
         from refresh_tokens t
        where coalesce(t.last_used_at, t.created_at) > now() - interval '7 days'
          ${schoolIds ? "and t.school_id = any($1::uuid[])" : ""}
        group by t.school_id`,
      params,
    );
    // students on the rolls (Module 5), not student sign-ins
    const students = await this.report.query<{ school_id: string; n: number }>(
      `select st.school_id, count(*)::int as n
         from students st
        where st.status = 'active' ${schoolIds ? "and st.school_id = any($1::uuid[])" : ""}
        group by st.school_id`,
      params,
    );
    const out = new Map<string, SchoolCounts>();
    for (const p of people) out.set(p.school_id, { staff: p.staff, students: 0, parents: p.parents, activeLast7Days: 0 });
    for (const st of students) out.set(st.school_id, { ...(out.get(st.school_id) ?? EMPTY_COUNTS), students: st.n });
    for (const a of active) out.set(a.school_id, { ...(out.get(a.school_id) ?? EMPTY_COUNTS), activeLast7Days: a.n });
    return out;
  }

  private view(s: SchoolRow, counts: SchoolCounts): PlatformSchool {
    const brand = brandOf(s);
    return {
      id: s.id,
      name: s.name,
      code: s.code,
      slug: s.slug,
      board: s.board,
      timezone: s.timezone,
      status: s.status,
      plan: s.plan ? { id: s.plan.id, code: s.plan.code, name: s.plan.name } : null,
      customModules: s.customModules.length > 0,
      brand: { color: brand.color ?? null, appName: brand.appName ?? null, logoUrl: logoUrl(s.id, brand) },
      address: (s.address as SchoolAddress | null) ?? null,
      contact: readSchoolContact(s.contact),
      customDomain: s.customDomain,
      adminUrl: this.adminUrl(s.slug),
      createdAt: s.createdAt.toISOString(),
      counts,
    };
  }

  async list(q: { q?: string; status?: SchoolStatus } = {}): Promise<PlatformSchool[]> {
    const term = q.q?.trim();
    const rows = await this.db.platform((tx) =>
      tx.school.findMany({
        where: {
          status: q.status,
          OR: term
            ? [
                { name: { contains: term, mode: "insensitive" } },
                { code: { contains: term, mode: "insensitive" } },
                { slug: { contains: term, mode: "insensitive" } },
              ]
            : undefined,
        },
        include: { plan: { include: { modules: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    const counts = await this.counts(rows.map((r) => r.id));
    return rows.map((r) => this.view(r, counts.get(r.id) ?? EMPTY_COUNTS));
  }

  async overview(): Promise<PlatformOverview> {
    const [schools, fees] = await Promise.all([this.list(), this.fees()]);
    const byStatus = { trial: 0, active: 0, suspended: 0, archived: 0 } as Record<SchoolStatus, number>;
    const feeTotals = { thisMonth: 0, lastMonth: 0, receiptsThisMonth: 0, onlineThisMonth: 0, thisYear: 0, schoolsTakingFees: 0 };
    const totals = { schools: schools.length, byStatus, staff: 0, students: 0, parents: 0, activeLast7Days: 0, fees: feeTotals };
    for (const s of schools) {
      byStatus[s.status] += 1;
      if (s.status === "archived") continue;
      totals.staff += s.counts.staff;
      totals.students += s.counts.students;
      totals.parents += s.counts.parents;
      totals.activeLast7Days += s.counts.activeLast7Days;
    }
    for (const f of fees) {
      feeTotals.thisMonth += f.thisMonth;
      feeTotals.lastMonth += f.lastMonth;
      feeTotals.receiptsThisMonth += f.receiptsThisMonth;
      feeTotals.onlineThisMonth += f.onlineThisMonth;
      feeTotals.thisYear += f.thisYear;
      if (f.thisYear > 0) feeTotals.schoolsTakingFees += 1;
    }
    return { totals, schools, fees: fees.filter((f) => f.thisYear > 0) };
  }

  /**
   * Fees each school (not archived) has taken, from the report role: paid
   * receipts only. Months run in the school's own time zone; the year is the
   * school's current one. Most this year first.
   */
  async fees(): Promise<SchoolFees[]> {
    const rows = await this.report.query<{
      school_id: string;
      this_month: string;
      last_month: string;
      receipts_this_month: number;
      online_this_month: string;
      this_year: string;
      year_name: string | null;
    }>(
      `with t as (
         select s.id as school_id, date_trunc('month', now() at time zone s.timezone)::date as m
           from schools s
          where s.status <> 'archived'
       )
       select r.school_id,
              coalesce(sum(r.amount) filter (where r.paid_on >= t.m), 0)::bigint as this_month,
              coalesce(sum(r.amount) filter (where r.paid_on >= (t.m - interval '1 month')::date and r.paid_on < t.m), 0)::bigint as last_month,
              (count(*) filter (where r.paid_on >= t.m))::int as receipts_this_month,
              coalesce(sum(r.amount) filter (where r.paid_on >= t.m and r.source = 'online'), 0)::bigint as online_this_month,
              coalesce(sum(r.amount) filter (where se.status = 'current'), 0)::bigint as this_year,
              max(se.name) filter (where se.status = 'current') as year_name
         from fee_receipts r
         join t on t.school_id = r.school_id
         join academic_sessions se on se.school_id = r.school_id and se.id = r.session_id
        where r.status = 'paid'
        group by r.school_id`,
      [],
    );
    return rows
      .map((r) => ({
        schoolId: r.school_id,
        thisMonth: Number(r.this_month),
        lastMonth: Number(r.last_month),
        receiptsThisMonth: r.receipts_this_month,
        onlineThisMonth: Number(r.online_this_month),
        thisYear: Number(r.this_year),
        yearName: r.year_name,
      }))
      .sort((a, b) => b.thisYear - a.thisYear || b.thisMonth - a.thisMonth);
  }

  async find(id: string): Promise<SchoolRow> {
    if (!UUID.test(id)) throw Errors.notFound("School");
    const s = await this.db.platform((tx) => tx.school.findUnique({ where: { id }, include: { plan: { include: { modules: true } } } }));
    if (!s) throw Errors.notFound("School");
    return s;
  }

  async detail(id: string): Promise<PlatformSchoolDetail> {
    const s = await this.find(id);
    const counts = (await this.counts([s.id])).get(s.id) ?? EMPTY_COUNTS;
    const admins = await this.report.query<{ n: number; first_login: Date | null }>(
      `select count(*)::int as n, min(u.last_login_at) as first_login
         from memberships m
         join roles r on r.school_id = m.school_id and r.id = m.role_id
         join users u on u.id = m.user_id
        where m.school_id = $1 and r.key = 'school_admin' and m.status = 'active'`,
      [s.id],
    );
    const a = admins[0] ?? { n: 0, first_login: null };
    const [year] = await this.report.query<YearCounts>(
      `select y.name as year,
              (select count(*)::int from classes c where c.school_id = y.school_id and c.session_id = y.id) as classes,
              (select count(*)::int from sections x join classes c on c.school_id = x.school_id and c.id = x.class_id
                where x.school_id = y.school_id and c.session_id = y.id) as sections,
              (select count(*)::int from fee_plans p join classes c on c.school_id = p.school_id and c.id = p.class_id
                where p.school_id = y.school_id and c.session_id = y.id and p.status = 'published') as fee_plans
         from academic_sessions y
        where y.school_id = $1 and y.status = 'current'`,
      [s.id],
    );
    return {
      ...this.view(s, counts),
      modules: modulesOf(s),
      limits: limitsOf(s.plan?.limits),
      checklist: this.checklist(s, counts, a.n, a.first_login, year ?? null),
      signedOutAt: s.signedOutAt?.toISOString() ?? null,
    };
  }

  /** What is left before the school runs on its own; later modules fill in their items. */
  private checklist(s: SchoolRow, counts: SchoolCounts, admins: number, firstLogin: Date | null, year: YearCounts | null): ChecklistItem[] {
    const brand = brandOf(s);
    const address = (s.address ?? {}) as SchoolAddress;
    const item = (key: string, label: string, done: boolean, detail: string, upcoming: string | null = null): ChecklistItem => ({
      key,
      label,
      done,
      detail,
      upcoming,
    });
    return [
      item(
        "details",
        "School details",
        Boolean(s.board && address.city),
        s.board && address.city ? `${s.board}, ${address.city}` : "Add the board and the city.",
      ),
      item(
        "brand",
        "Brand",
        Boolean(brand.color),
        brand.color
          ? [`Colour ${brand.color}`, brand.appName ? `app name ${brand.appName}` : null, brand.logoKey ? "logo added" : "no logo yet"]
              .filter(Boolean)
              .join(", ")
          : "Pick the school's colour.",
      ),
      item(
        "plan",
        "Plan and modules",
        Boolean(s.plan),
        s.plan ? `${s.plan.name}: ${modulesOf(s).length} modules${s.customModules.length ? ", chosen by hand" : ""}` : "Pick a plan.",
      ),
      item(
        "admin",
        "First admin",
        admins > 0,
        admins > 0 ? `${admins} school admin${admins === 1 ? "" : "s"}` : "Add the person who will run the admin panel.",
      ),
      item(
        "admin-signed-in",
        "Admin has signed in",
        Boolean(firstLogin),
        firstLogin ? "They have signed in and chosen their password." : "Waiting for their first sign-in with the temporary password.",
      ),
      item(
        "staff",
        "Staff accounts",
        counts.staff >= 3,
        `${counts.staff} staff so far. The admin adds the principal, accounts and front office from Team access.`,
      ),
      item(
        "classes",
        "Classes, sections and subjects",
        Boolean(year?.classes),
        year?.classes
          ? `${year.classes} ${year.classes === 1 ? "class" : "classes"}, ${year.sections} ${year.sections === 1 ? "section" : "sections"} in ${year.year}`
          : "The admin sets them up in Classes, in one step for a usual school.",
      ),
      item(
        "students",
        "Students and parents",
        counts.students > 0,
        counts.students > 0
          ? `${counts.students} ${counts.students === 1 ? "student" : "students"}, ${counts.parents} ${counts.parents === 1 ? "parent" : "parents"}`
          : "Added in Students, or imported from the Excel template.",
      ),
      ...(modulesOf(s).includes("fees")
        ? [
            item(
              "fees",
              "Fee structure",
              Boolean(year?.fee_plans),
              year?.fee_plans
                ? `Fees published for ${year.fee_plans} of ${year.classes} ${year.classes === 1 ? "class" : "classes"} in ${year.year}`
                : "The accounts office sets the fee heads and each class's instalments in Fees, and publishes them.",
            ),
          ]
        : []),
      item("live", "Live", s.status === "active", s.status === "active" ? "The school is live." : "Switch from trial to live when they are ready."),
    ];
  }

  /** Who from the platform opened this school and why (read with the report role: no new visit). */
  async visits(schoolId: string, cursor?: string, limit = 30): Promise<PlatformVisitPage> {
    await this.find(schoolId);
    return this.visitPage((sql, params) => this.report.query(sql, params), schoolId, cursor, limit);
  }

  /** One page of a school's platform_access_log, newest first, with the visitors' names. */
  async visitPage(
    query: <T>(sql: string, params: unknown[]) => Promise<T[]>,
    schoolId: string,
    cursor: string | undefined,
    limit: number,
  ): Promise<PlatformVisitPage> {
    const rows = await query<{
      id: string;
      platform_user_id: string;
      reason: string;
      access: string;
      method: string | null;
      path: string | null;
      created_at: Date;
    }>(
      `select id, platform_user_id, reason, access, method, path, created_at
         from platform_access_log
        where school_id = $1 ${cursor && UUID.test(cursor) ? "and id < $3::uuid" : ""}
        order by id desc
        limit $2`,
      cursor && UUID.test(cursor) ? [schoolId, limit + 1, cursor] : [schoolId, limit + 1],
    );
    const page = rows.slice(0, limit);
    const ids = [...new Set(page.map((r) => r.platform_user_id))];
    const people = await this.db.platform((tx) => tx.platformUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } }));
    const byId = new Map(people.map((p) => [p.id, p]));
    return {
      items: page.map((r) => ({
        id: r.id,
        at: new Date(r.created_at).toISOString(),
        who: { id: r.platform_user_id, name: byId.get(r.platform_user_id)?.name ?? "Former platform user", role: byId.get(r.platform_user_id)?.role ?? null },
        reason: r.reason,
        access: r.access === "write" ? "write" : "read",
        method: r.method,
        path: r.path,
      })),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /* ------------------------------------------------------------ writes */

  /** A visit row in the school's own log, inside the same transaction as the change. */
  visitRow(tx: Tx, a: Actor, schoolId: string, reason: string, method: string, path: string) {
    return tx.platformAccessLog.create({
      data: { schoolId, platformUserId: a.who.platformUserId, reason: reason.slice(0, 500), access: "write", method, path, ip: a.ip, requestId: a.requestId },
    });
  }

  auditAs(
    tx: Tx,
    a: Actor,
    schoolId: string,
    e: { action: string; entity: string; entityId?: string; subject?: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null },
  ) {
    return audit(tx, schoolId, { ...e, actorId: a.who.platformUserId, actorType: "platform", ip: a.ip, requestId: a.requestId });
  }

  /**
   * Add someone as School admin: an existing account (matched by email or
   * phone) keeps its password; a new one gets a temporary password, shown
   * once, to be changed at the first sign-in.
   */
  private async grantAdmin(
    tx: Tx,
    a: Actor,
    schoolId: string,
    input: { name: string; email?: string; phone?: string },
  ): Promise<IssuedCredentials & { membershipId: string }> {
    const roles = await ensureDefaultRoles(tx, schoolId);
    const byEmail = input.email ? await tx.user.findUnique({ where: { email: input.email } }) : null;
    const byPhone = input.phone ? await tx.user.findUnique({ where: { phone: input.phone } }) : null;
    if (byEmail && byPhone && byEmail.id !== byPhone.id)
      throw Errors.conflict("PERSON_MISMATCH", "That email and that mobile number belong to two different people.");
    const existing = byEmail ?? byPhone;
    let temporary: string | null = null;
    let userId: string;
    if (existing) {
      userId = existing.id;
      if (!existing.active) throw Errors.conflict("PERSON_INACTIVE", `${existing.name}'s account is switched off. Ask support to switch it on first.`);
      if (!existing.passwordHash) {
        // someone who signed in by SMS code only (a parent): give them a password for the admin panel
        temporary = temporaryPassword();
        await tx.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(temporary), mustChangePassword: true } });
      }
    } else {
      temporary = temporaryPassword();
      const created = await tx.user.create({
        data: {
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          passwordHash: await hashPassword(temporary),
          mustChangePassword: true,
        },
      });
      userId = created.id;
    }
    const dup = await tx.membership.findFirst({ where: { schoolId, userId, roleId: roles.school_admin } });
    if (dup) throw Errors.conflict("ALREADY_MEMBER", `${existing?.name ?? input.name} is already a School admin here.`);
    const m = await tx.membership.create({ data: { schoolId, userId, roleId: roles.school_admin } });
    const person = existing ?? { name: input.name, email: input.email ?? null, phone: input.phone ?? null };
    await this.auditAs(tx, a, schoolId, {
      action: "member.add",
      entity: "membership",
      entityId: m.id,
      subject: person.name,
      after: { role: "School admin", existingPerson: Boolean(existing), passwordSet: Boolean(temporary) },
    });
    return { membershipId: m.id, name: person.name, email: person.email, phone: person.phone, temporaryPassword: temporary, existingPerson: Boolean(existing) };
  }

  async create(
    a: Actor,
    input: {
      name: string;
      code: string;
      slug: string;
      board?: string;
      timezone: string;
      address?: SchoolAddress;
      planId: string;
      /** features picked by hand; left out: the plan's */
      modules?: string[];
      status: "trial" | "active";
      brand: { color: string; appName?: string };
      admin: { name: string; email?: string; phone?: string };
    },
  ): Promise<CreatedSchool> {
    const plan = await this.db.platform((tx) => tx.plan.findUnique({ where: { id: input.planId }, include: { modules: true } }));
    if (!plan || !plan.active) throw Errors.validation("Pick a plan that is on offer.");
    // a choice that matches the plan is kept as "the plan's", so the school follows later changes to the plan
    const custom = customModules(input.modules, plan.modules.map((m) => m.module));
    const id = uuidv7();
    let admin: IssuedCredentials;
    try {
      admin = await this.db.school(
        id,
        async (tx) => {
          await tx.school.create({
            data: {
              id,
              name: input.name,
              code: input.code,
              slug: input.slug,
              board: input.board ?? null,
              timezone: input.timezone,
              address: input.address ? (input.address as Prisma.InputJsonValue) : Prisma.DbNull,
              planId: plan.id,
              customModules: custom,
              status: input.status,
              brand: { color: input.brand.color, ...(input.brand.appName ? { appName: input.brand.appName } : {}) },
              // the admin panel's second sign-in step, as the design asks; the school can change it in Team access
              signInCode: true,
            },
          });
          // its first academic year, so the school can set up classes straight away
          await ensureCurrentSession(tx, id);
          await this.visitRow(tx, a, id, "Set up the school", "POST", "/api/v2/platform/schools");
          await this.auditAs(tx, a, id, {
            action: "school.create",
            entity: "school",
            entityId: id,
            subject: input.name,
            after: { code: input.code, slug: input.slug, plan: plan.name, ...(custom.length ? { modules: custom } : {}), status: input.status },
          });
          const { membershipId: _m, ...issued } = await this.grantAdmin(tx, a, id, input.admin);
          return issued;
        },
        { timeoutMs: 30_000 },
      );
    } catch (e) {
      throw uniqueClash(e) ?? e;
    }
    return { school: await this.detail(id), admin };
  }

  /** Are a code and an admin address free? For the new-school form, as people type. */
  async availability(q: { code?: string; slug?: string }) {
    const [code, slug] = await this.db.platform(async (tx) => [
      q.code ? await tx.school.findUnique({ where: { code: q.code.trim().toUpperCase() }, select: { id: true } }) : null,
      q.slug ? await tx.school.findUnique({ where: { slug: q.slug.trim().toLowerCase() }, select: { id: true } }) : null,
    ]);
    const slugValue = q.slug?.trim().toLowerCase();
    return { code: q.code ? !code : null, slug: q.slug ? !slug : null, adminUrl: slugValue ? this.adminUrl(slugValue) : null };
  }

  async update(
    a: Actor,
    id: string,
    input: {
      name?: string;
      board?: string | null;
      timezone?: string;
      address?: SchoolAddress | null;
      brand?: { color?: string; appName?: string };
      customDomain?: string | null;
    },
  ): Promise<PlatformSchoolDetail> {
    const s = await this.find(id);
    const brand = brandOf(s);
    const nextBrand = input.brand ? { ...brand, ...input.brand } : brand;
    if (input.brand && input.brand.appName === "") delete nextBrand.appName;
    const before = {
      name: s.name,
      board: s.board,
      timezone: s.timezone,
      address: s.address,
      color: brand.color ?? null,
      appName: brand.appName ?? null,
      customDomain: s.customDomain,
    };
    try {
      await this.db.school(id, async (tx) => {
        const u = await tx.school.update({
          where: { id },
          data: {
            name: input.name,
            board: input.board === undefined ? undefined : input.board,
            timezone: input.timezone,
            address: input.address === undefined ? undefined : input.address === null ? Prisma.DbNull : (input.address as Prisma.InputJsonValue),
            brand: input.brand ? brandJson(nextBrand) : undefined,
            customDomain: input.customDomain === undefined ? undefined : input.customDomain,
          },
        });
        const ub = brandOf(u);
        await this.visitRow(tx, a, id, "Changed the school's details", "PATCH", `/api/v2/platform/schools/${id}`);
        await this.auditAs(tx, a, id, {
          action: "school.update",
          entity: "school",
          entityId: id,
          subject: u.name,
          before,
          after: {
            name: u.name,
            board: u.board,
            timezone: u.timezone,
            address: u.address,
            color: ub.color ?? null,
            appName: ub.appName ?? null,
            customDomain: u.customDomain,
          },
        });
      });
    } catch (e) {
      throw uniqueClash(e) ?? e;
    }
    return this.detail(id);
  }

  /* ------------------------------------------------------------ logo */

  /** A signed link to upload the school's logo straight to the file store. */
  async logoUpload(id: string, input: LogoUpload): Promise<UploadTicket> {
    const s = await this.find(id);
    return this.files.createUpload(s.id, { purpose: "school-logo", contentType: input.contentType, size: input.size, name: input.name });
  }

  /** After the upload: the new logo shows everywhere; the old file is kept as an earlier version. */
  async setLogo(a: Actor, id: string, input: LogoConfirm): Promise<PlatformSchoolDetail> {
    const s = await this.find(id);
    const brand = brandOf(s);
    await this.db.school(id, async (tx) => {
      const previous = brand.logoKey ? await tx.file.findFirst({ where: { schoolId: id, key: brand.logoKey, deletedAt: null } }) : null;
      const file = await this.files.confirmUpload(tx, id, {
        purpose: "school-logo",
        key: input.key,
        contentType: input.contentType,
        size: input.size,
        name: input.name,
        replacesId: previous?.id ?? null,
      });
      if (previous) await tx.file.update({ where: { id: previous.id }, data: { deletedAt: new Date() } });
      await tx.school.update({ where: { id }, data: { brand: brandJson({ ...brand, logoKey: file.key, logoVersion: file.id.slice(-12) }) } });
      await this.visitRow(tx, a, id, "Changed the school's logo", "PUT", `/api/v2/platform/schools/${id}/logo`);
      await this.auditAs(tx, a, id, {
        action: "school.logo",
        entity: "school",
        entityId: id,
        subject: s.name,
        before: { logo: Boolean(previous) },
        after: { logo: true, file: file.name ?? null },
      });
    });
    return this.detail(id);
  }

  async removeLogo(a: Actor, id: string): Promise<PlatformSchoolDetail> {
    const s = await this.find(id);
    const brand = brandOf(s);
    if (!brand.logoKey) return this.detail(id);
    await this.db.school(id, async (tx) => {
      await tx.file.updateMany({ where: { schoolId: id, key: brand.logoKey, deletedAt: null }, data: { deletedAt: new Date() } });
      await tx.school.update({ where: { id }, data: { brand: brandJson({ ...brand, logoKey: undefined, logoVersion: undefined }) } });
      await this.visitRow(tx, a, id, "Removed the school's logo", "DELETE", `/api/v2/platform/schools/${id}/logo`);
      await this.auditAs(tx, a, id, { action: "school.logo", entity: "school", entityId: id, subject: s.name, before: { logo: true }, after: { logo: false } });
    });
    return this.detail(id);
  }

  /** For the public logo link: a short-lived signed link to the current logo, or null. */
  async logoLink(id: string): Promise<string | null> {
    if (!UUID.test(id)) return null;
    const s = await this.db.platform((tx) => tx.school.findUnique({ where: { id }, select: { brand: true, status: true } }));
    const key = s && s.status !== "archived" ? readBrand(s.brand).logoKey : undefined;
    return key ? this.store.signDownload(key, { inline: true, expiresInSec: 3600 }) : null;
  }

  /** Every school's own domain (archived schools left out), for the edge server that issues their certificates. */
  async customDomains(): Promise<string[]> {
    const rows = await this.db.platform((tx) =>
      tx.school.findMany({
        where: { status: { not: "archived" }, customDomain: { not: null } },
        select: { customDomain: true },
        orderBy: { customDomain: "asc" },
      }),
    );
    return rows.flatMap((r) => (r.customDomain ? [r.customDomain] : []));
  }

  /** The school an admin panel address belongs to (its <slug> subdomain or custom domain), for the sign-in screen. */
  async schoolForHost(host: string): Promise<SchoolBrief | null> {
    const h = host.trim().toLowerCase().replace(/:\d+$/, "");
    if (!/^[a-z0-9.-]{1,253}$/.test(h)) return null;
    const marker = "slugmarker";
    const pattern = new URL(env().ADMIN_URL_PATTERN.replace("{slug}", marker)).hostname;
    const [pre = "", post = ""] = pattern.split(marker);
    const slug = h.startsWith(pre) && h.endsWith(post) && h.length > pre.length + post.length ? h.slice(pre.length, h.length - post.length) : null;
    const s = await this.db.platform((tx) =>
      tx.school.findFirst({
        where: { status: { not: "archived" }, OR: [{ customDomain: h }, ...(slug && /^[a-z0-9-]+$/.test(slug) ? [{ slug }] : [])] },
        select: { id: true, name: true, code: true, slug: true, brand: true },
      }),
    );
    if (!s) return null;
    const brand = brandOf(s);
    return { id: s.id, name: s.name, code: s.code, slug: s.slug, color: brand.color ?? null, logoUrl: logoUrl(s.id, brand) };
  }

  async setStatus(a: Actor, id: string, input: { status: SchoolStatus; reason: string }): Promise<PlatformSchoolDetail> {
    const s = await this.find(id);
    if (s.status === input.status) return this.detail(id);
    if (!STATUS_MOVES[s.status].includes(input.status)) {
      throw Errors.validation(
        `A school that is ${SCHOOL_STATUS_LABEL[s.status].toLowerCase()} can't be made ${SCHOOL_STATUS_LABEL[input.status].toLowerCase()} directly.`,
      );
    }
    // onboarding takes schools live; suspending and archiving are for super admins
    if (a.who.role !== "super_admin" && !(s.status === "trial" && input.status === "active")) throw Errors.forbidden("change this school's status");
    await this.db.school(id, async (tx) => {
      await tx.school.update({ where: { id }, data: { status: input.status } });
      await this.visitRow(tx, a, id, input.reason, "PUT", `/api/v2/platform/schools/${id}/status`);
      await this.auditAs(tx, a, id, {
        action: "school.status",
        entity: "school",
        entityId: id,
        subject: s.name,
        before: { status: s.status },
        after: { status: input.status, reason: input.reason },
      });
    });
    return this.detail(id);
  }

  /**
   * Breach response: every sign-in at the school ends now. Access tokens issued before this moment are refused on
   * their next request (the guard reads the school on every request) and the refresh tokens are revoked, so the
   * admin panel and the apps go back to their sign-in screens. People sign in again as usual; nothing else changes.
   * Logged as a visit (the school sees why) and in the school's audit log.
   */
  async signOutEveryone(a: Actor, id: string, input: { reason: string }): Promise<SignedOutEveryone> {
    const s = await this.find(id);
    const now = new Date();
    const sessions = await this.db.school(id, async (tx) => {
      await tx.school.update({ where: { id }, data: { signedOutAt: now } });
      const live = await tx.refreshToken.count({ where: { schoolId: id, revokedAt: null, rotatedAt: null, expiresAt: { gt: now } } });
      await tx.refreshToken.updateMany({ where: { schoolId: id, revokedAt: null }, data: { revokedAt: now, revokedReason: "signed_out_by_platform" } });
      await this.visitRow(tx, a, id, input.reason, "POST", `/api/v2/platform/schools/${id}/sign-out-everyone`);
      await this.auditAs(tx, a, id, {
        action: "auth.sign_out_everyone",
        entity: "school",
        entityId: id,
        subject: s.name,
        after: { sessions: live, reason: input.reason },
      });
      return live;
    });
    return { signedOutAt: now.toISOString(), sessions };
  }

  /**
   * Move a school to another plan, and optionally pick its features by hand
   * (null or left out: the plan's). Role grants outside the new set are not
   * deleted: they stop working at once (the guard checks the modules on every
   * request) and come back if the modules do. The answer lists what changed.
   */
  async setPlan(a: Actor, id: string, planId: string, modules?: string[] | null): Promise<PlanChange> {
    const s = await this.find(id);
    const plan = await this.db.platform((tx) => tx.plan.findUnique({ where: { id: planId }, include: { modules: true } }));
    if (!plan) throw Errors.notFound("Plan");
    if (!plan.active && s.planId !== plan.id) throw Errors.validation("That plan is no longer on offer.");
    const planModules = plan.modules.map((m) => m.module);
    const custom = customModules(modules, planModules);
    const before = modulesOf(s);
    const after = schoolModules(custom, planModules);
    const planChanged = s.planId !== plan.id;
    const customChanged = custom.join(",") !== s.customModules.join(",");
    const diff = await this.db.school(id, async (tx) => {
      const roles = await tx.role.findMany({ where: { schoolId: id }, include: { permissions: { select: { permission: true } } }, orderBy: { name: "asc" } });
      const label = (k: string) => permissionInfo(k)?.label ?? k;
      const off: PlanChange["switchedOff"] = [];
      const on: PlanChange["switchedOn"] = [];
      for (const r of roles) {
        const keys = r.permissions.map((p) => p.permission);
        const lost = keys.filter((k) => inPlan(k, before) && !inPlan(k, after)).map(label);
        const won = keys.filter((k) => !inPlan(k, before) && inPlan(k, after)).map(label);
        if (lost.length) off.push({ role: r.name, permissions: lost });
        if (won.length) on.push({ role: r.name, permissions: won });
      }
      if (planChanged || customChanged) {
        await tx.school.update({ where: { id }, data: { planId: plan.id, customModules: custom } });
        const what = planChanged
          ? `Changed the plan to ${plan.name}${custom.length ? ", with features chosen by hand" : ""}`
          : custom.length
            ? "Chose the school's features by hand"
            : `Gave the school ${plan.name}'s features`;
        await this.visitRow(tx, a, id, what, "PUT", `/api/v2/platform/schools/${id}/plan`);
        await this.auditAs(tx, a, id, {
          action: "school.plan",
          entity: "school",
          entityId: id,
          subject: s.name,
          before: { plan: s.plan?.name ?? null, modules: before, chosenByHand: s.customModules.length > 0 },
          after: { plan: plan.name, modules: after, chosenByHand: custom.length > 0 },
        });
      }
      return { off, on };
    });
    return { school: await this.detail(id), switchedOff: diff.off, switchedOn: diff.on };
  }

  /* -------------------------------------- inside a school (visit logged) */

  async admins(v: Visit): Promise<SchoolAdmin[]> {
    return this.db.school(v.schoolId, async (tx) => {
      const rows = await tx.membership.findMany({
        where: { schoolId: v.schoolId, role: { key: "school_admin" } },
        include: { user: { select: { id: true, name: true, email: true, phone: true, passwordHash: true, mustChangePassword: true, lastLoginAt: true } } },
        orderBy: { createdAt: "asc" },
      });
      return rows.map((m) => ({
        membershipId: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        phone: m.user.phone,
        status: m.status === "active" ? "active" : "suspended",
        hasPassword: Boolean(m.user.passwordHash),
        mustChangePassword: m.user.mustChangePassword,
        lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null,
      }));
    });
  }

  async addAdmin(a: Actor, v: Visit, input: { name: string; email?: string; phone?: string }): Promise<IssuedCredentials> {
    try {
      return await this.db.school(v.schoolId, async (tx) => {
        const { membershipId: _m, ...issued } = await this.grantAdmin(tx, a, v.schoolId, input);
        return issued;
      });
    } catch (e) {
      throw uniqueClash(e) ?? e;
    }
  }

  /** A new temporary password for a school admin who is locked out. */
  resetAdmin(a: Actor, v: Visit, membershipId: string): Promise<IssuedCredentials> {
    return this.resetPassword(a, v, membershipId, "school_admin");
  }

  /** A new temporary password for any member of the school's staff. */
  resetPerson(a: Actor, v: Visit, membershipId: string): Promise<IssuedCredentials> {
    return this.resetPassword(a, v, membershipId, "staff");
  }

  /**
   * Staff whose name, email or mobile number matches, for a sign-in call: at
   * most 10, so it is a lookup and not a directory. Students and parents are
   * left out (the school gives students their sign-in; parents use SMS codes).
   */
  async findPeople(v: Visit, q: string): Promise<SchoolPerson[]> {
    const digits = q.replace(/\D/g, "");
    const or: Prisma.UserWhereInput[] = [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }];
    // a number only when it reads as one (as the staff search does): an email with digits in it isn't a phone
    if (/^[\d\s+()-]+$/.test(q) && digits.length >= 4) or.push({ phone: { contains: digits.slice(-10) } });
    const rows = await this.db.school(v.schoolId, (tx) =>
      tx.membership.findMany({
        where: { schoolId: v.schoolId, role: { audience: "staff" }, user: { OR: or } },
        include: {
          role: { select: { name: true } },
          user: { select: { id: true, name: true, email: true, phone: true, passwordHash: true, mustChangePassword: true, lastLoginAt: true } },
        },
        orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
        take: 10,
      }),
    );
    const elsewhere = new Map<string, string[]>();
    for (const r of rows) elsewhere.set(r.userId, await this.otherSchools(r.userId, v.schoolId));
    return rows.map((m) => ({
      membershipId: m.id,
      userId: m.user.id,
      name: m.user.name,
      role: m.role.name,
      email: m.user.email,
      phone: m.user.phone,
      status: m.status === "active" ? "active" : "suspended",
      hasPassword: Boolean(m.user.passwordHash),
      mustChangePassword: m.user.mustChangePassword,
      lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null,
      otherSchools: elsewhere.get(m.userId) ?? [],
    }));
  }

  /** The names of the other schools where this person is active (read as the person, under row-level security). */
  private async otherSchools(userId: string, schoolId: string): Promise<string[]> {
    const ids = await this.db.user(userId, (tx) =>
      tx.membership.findMany({ where: { userId, schoolId: { not: schoolId }, status: "active" }, select: { schoolId: true } }),
    );
    if (!ids.length) return [];
    const schools = await this.db.platform((tx) =>
      tx.school.findMany({ where: { id: { in: ids.map((m) => m.schoolId) } }, select: { name: true }, orderBy: { name: "asc" } }),
    );
    return [...new Set(schools.map((s) => s.name))];
  }

  /**
   * A forgotten password, after the platform team has checked who is
   * calling: a temporary password, shown once and changed at the next
   * sign-in. One password serves every school the person uses, so they are
   * signed out at each of them, each of those schools' logs says so, and a
   * lock from wrong attempts is lifted so the new password works at once.
   */
  private async resetPassword(a: Actor, v: Visit, membershipId: string, who: "school_admin" | "staff"): Promise<IssuedCredentials> {
    const what = who === "school_admin" ? "Admin" : "Member of staff";
    if (!UUID.test(membershipId)) throw Errors.notFound(what);
    const m = await this.db.school(v.schoolId, (tx) =>
      tx.membership.findFirst({
        where: { id: membershipId, schoolId: v.schoolId, role: who === "school_admin" ? { key: "school_admin" } : { audience: "staff" } },
        include: { user: true },
      }),
    );
    if (!m) throw Errors.notFound(what);
    const temporary = temporaryPassword();
    const passwordHash = await hashPassword(temporary);
    const others = (await this.db.user(m.userId, (tx) => tx.membership.findMany({ where: { userId: m.userId }, select: { schoolId: true } })))
      .map((r) => r.schoolId)
      .filter((id, i, all) => id !== v.schoolId && all.indexOf(id) === i);
    const ended = { revokedAt: new Date(), revokedReason: "password_reset" };

    await this.db.school(v.schoolId, async (tx) => {
      await tx.user.update({ where: { id: m.userId }, data: { passwordHash, mustChangePassword: true } });
      const r = await tx.refreshToken.updateMany({ where: { schoolId: v.schoolId, userId: m.userId, revokedAt: null }, data: ended });
      await this.auditAs(tx, a, v.schoolId, {
        action: "auth.password_reset",
        entity: "user",
        entityId: m.userId,
        subject: m.user.name,
        after: { by: "platform", devices: r.count, otherSchools: others.length },
      });
    });
    // the other schools: their sign-ins end too, and their own logs say why
    for (const schoolId of others) {
      await this.db.school(schoolId, async (tx) => {
        const r = await tx.refreshToken.updateMany({ where: { schoolId, userId: m.userId, revokedAt: null }, data: ended });
        await this.visitRow(
          tx,
          a,
          schoolId,
          `Signed ${m.user.name} out after a password reset asked for at another school`,
          "POST",
          `/api/v2/platform/schools/:schoolId/${who === "school_admin" ? "admins" : "people"}/:membershipId/reset-password`,
        );
        await this.auditAs(tx, a, schoolId, {
          action: "auth.password_reset",
          entity: "user",
          entityId: m.userId,
          subject: m.user.name,
          after: { by: "platform", devices: r.count, elsewhere: true },
        });
      });
    }
    for (const key of [m.user.email, m.user.phone]) if (key) await this.limits.clear("pw", key);
    return { name: m.user.name, email: m.user.email, phone: m.user.phone, temporaryPassword: temporary, existingPerson: true };
  }

  /** A read-only look inside a school for support: who is there, recent changes and sign-ins. No personal details beyond names. */
  async support(v: Visit): Promise<SupportView> {
    return this.db.school(v.schoolId, async (tx) => {
      const roles = await tx.role.findMany({
        where: { schoolId: v.schoolId },
        include: { _count: { select: { memberships: { where: { status: "active" } } } } },
        orderBy: [{ audience: "asc" }, { name: "asc" }],
      });
      const people = { staff: 0, student: 0, parent: 0 } as SupportView["people"];
      for (const r of roles) people[r.audience] += r._count.memberships;

      const changes = await tx.auditLog.findMany({ where: { schoolId: v.schoolId }, orderBy: { id: "desc" }, take: 15 });
      const userIds = [...new Set(changes.filter((c) => c.actorType === "user" && c.actorId).map((c) => c.actorId!))];
      const platformIds = [...new Set(changes.filter((c) => c.actorType === "platform" && c.actorId).map((c) => c.actorId!))];
      const users = new Map((await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      const staff = new Map(
        (await tx.platformUser.findMany({ where: { id: { in: platformIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
      );

      const signIns = await tx.membership.findMany({
        where: { schoolId: v.schoolId, status: "active", user: { lastLoginAt: { not: null } } },
        include: { user: { select: { name: true, lastLoginAt: true } }, role: { select: { name: true } } },
        orderBy: { user: { lastLoginAt: "desc" } },
        take: 10,
      });

      return {
        people,
        roles: roles.map((r) => ({ id: r.id, name: r.name, color: r.color, audience: r.audience, members: r._count.memberships })),
        recentChanges: changes.map((c) => ({
          id: c.id,
          at: c.createdAt.toISOString(),
          action: c.action,
          subject: c.subject,
          actor:
            c.actorType === "platform"
              ? `${staff.get(c.actorId ?? "") ?? "Platform team"} (platform)`
              : c.actorType === "system"
                ? "System"
                : (users.get(c.actorId ?? "") ?? "Someone removed"),
        })),
        recentSignIns: signIns.map((m) => ({ name: m.user.name, role: m.role.name, at: m.user.lastLoginAt!.toISOString() })),
      };
    });
  }

  /* ------------------------------------------------------------ plans */

  async plans(): Promise<PlanView[]> {
    const rows = await this.db.platform((tx) =>
      tx.plan.findMany({ include: { modules: true, _count: { select: { schools: true } } }, orderBy: [{ active: "desc" }, { createdAt: "asc" }] }),
    );
    return rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      modules: p.modules.map((m) => m.module),
      limits: limitsOf(p.limits),
      active: p.active,
      schools: p._count.schools,
    }));
  }

  async createPlan(input: { code: string; name: string; description?: string; modules: string[]; limits: PlanLimits; active: boolean }): Promise<PlanView> {
    try {
      const p = await this.db.platform((tx) =>
        tx.plan.create({
          data: {
            code: input.code,
            name: input.name,
            description: input.description ?? null,
            limits: input.limits as Prisma.InputJsonValue,
            active: input.active,
            modules: { create: [...new Set(input.modules)].map((module) => ({ module })) },
          },
        }),
      );
      return (await this.plans()).find((x) => x.id === p.id)!;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw Errors.conflict("CODE_TAKEN", "Another plan already uses that code.");
      throw e;
    }
  }

  async updatePlan(id: string, input: { name?: string; description?: string; modules?: string[]; limits?: PlanLimits; active?: boolean }): Promise<PlanView> {
    if (!UUID.test(id)) throw Errors.notFound("Plan");
    await this.db.platform(async (tx) => {
      // taking a plan off offer keeps it for the schools on it; new schools can't pick it
      const p = await tx.plan.findUnique({ where: { id }, select: { id: true } });
      if (!p) throw Errors.notFound("Plan");
      await tx.plan.update({
        where: { id },
        data: {
          name: input.name,
          description: input.description,
          limits: input.limits ? (input.limits as Prisma.InputJsonValue) : undefined,
          active: input.active,
        },
      });
      if (input.modules) {
        await tx.planModule.deleteMany({ where: { planId: id } });
        await tx.planModule.createMany({ data: [...new Set(input.modules)].map((module) => ({ planId: id, module })) });
      }
    });
    return (await this.plans()).find((x) => x.id === id)!;
  }
}
