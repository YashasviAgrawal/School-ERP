import { Inject, Injectable } from "@nestjs/common";
import {
  type AddStaffResult,
  type AttachFile,
  type MyPhotoConfirm,
  type MyPhotoUpload,
  type MyProfileInput,
  type StaffDetail,
  type StaffListItem,
  type StaffProfileInput,
  type StaffRoleOption,
  sectionLabel,
} from "@erp/contracts";
import { Prisma, hashPassword } from "@erp/db";
import type { z } from "zod";
import { can } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { temporaryPassword } from "../console/temp-password";
import { DB, type Db, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { FILE_STORE, type FileStore } from "../files/store";
import { currentSession } from "../academics/academics.service";
import { listWorkbook } from "./excel";

type StaffFilter = { q?: string; roleId?: string; status: "active" | "suspended" | "all" };
type Profile = { [K in keyof StaffProfileInput]?: StaffProfileInput[K] | null };
export type NewStaff = Profile & { name: string; phone?: string; email?: string; roleId: string };

const PROFILE_KEYS = ["employeeNo", "designation", "department", "joinedOn", "gender", "dateOfBirth", "qualification", "address"] as const;
const DATE_KEYS = new Set(["joinedOn", "dateOfBirth"]);

const memberInclude = (sessionId: string) =>
  ({
    user: { select: { id: true, name: true, phone: true, email: true, lastLoginAt: true } },
    role: { select: { id: true, name: true, color: true, key: true, audience: true } },
    staffProfile: { include: { photo: { select: { key: true } } } },
    assignments: {
      where: { section: { class: { sessionId } } },
      include: { section: { include: { class: { select: { name: true, position: true } } } }, subject: { select: { name: true } } },
    },
  }) satisfies Prisma.MembershipInclude;

type MemberRow = Prisma.MembershipGetPayload<{ include: ReturnType<typeof memberInclude> }>;

/**
 * Staff: everyone with a staff role, with the profile a school keeps
 * (employee number, designation, department, joining date…) and what they
 * teach this year. Adding a person here gives them their role; without
 * "Manage roles and team access", only a role that grants nothing beyond the
 * adder's own permissions can be given.
 */
@Injectable()
export class StaffService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly files: FilesService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private async view(m: MemberRow): Promise<StaffDetail> {
    const p = m.staffProfile;
    const classes = m.assignments
      .sort(
        (a, b) => a.section.class.position - b.section.class.position || a.section.name.localeCompare(b.section.name) || (a.kind === "class_teacher" ? -1 : 1),
      )
      .map((a) => ({
        sectionId: a.sectionId,
        label: sectionLabel(a.section.class.name, a.section.name),
        kind: a.kind,
        subjectId: a.subjectId,
        subject: a.subject?.name ?? null,
      }));
    return {
      membershipId: m.id,
      userId: m.userId,
      name: m.user.name,
      phone: m.user.phone,
      email: m.user.email,
      role: { id: m.role.id, name: m.role.name, color: m.role.color, key: m.role.key },
      status: m.status,
      employeeNo: p?.employeeNo ?? null,
      designation: p?.designation ?? null,
      department: p?.department ?? null,
      photoUrl: p?.photo ? await this.store.signDownload(p.photo.key, { inline: true, expiresInSec: 15 * 60 }) : null,
      classTeacherOf: classes.filter((x) => x.kind === "class_teacher").map((x) => x.label),
      subjects: classes.filter((x) => x.kind === "subject_teacher").length,
      teaches: [...new Set(classes.flatMap((x) => (x.subject ? [x.subject] : [])))],
      lastSignInAt: m.user.lastLoginAt?.toISOString() ?? null,
      joinedOn: isoDay(p?.joinedOn),
      gender: p?.gender ?? null,
      dateOfBirth: isoDay(p?.dateOfBirth),
      qualification: p?.qualification ?? null,
      address: p?.address ?? null,
      classes,
    };
  }

  private async findMember(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Staff member");
    const year = await currentSession(tx, schoolId);
    const m = await tx.membership.findFirst({ where: { id, schoolId }, include: memberInclude(year.id) });
    if (!m || m.role.audience !== "staff") throw Errors.notFound("Staff member");
    return m;
  }

  /** Staff matching the list's filters, in name order, with their full profiles. */
  private async find(tx: Tx, schoolId: string, q: StaffFilter) {
    const year = await currentSession(tx, schoolId);
    const text = q.q?.trim();
    const rows = await tx.membership.findMany({
      where: {
        schoolId,
        role: { audience: "staff" },
        roleId: q.roleId,
        status: q.status === "all" ? undefined : q.status,
        OR: text
          ? [
              { user: { name: { contains: text, mode: "insensitive" } } },
              { user: { email: { contains: text, mode: "insensitive" } } },
              // a phone number only when the text looks like one ("98100", "+91 98100 00005"), so "EMP-101" isn't any phone with 101 in it
              ...(/^[\d\s+()-]+$/.test(text) && text.replace(/\D/g, "").length >= 4 ? [{ user: { phone: { contains: text.replace(/\D/g, "") } } }] : []),
              { staffProfile: { employeeNo: { contains: text, mode: "insensitive" } } },
              { staffProfile: { designation: { contains: text, mode: "insensitive" } } },
            ]
          : undefined,
      },
      include: memberInclude(year.id),
    });
    const views = await Promise.all(rows.map((m) => this.view(m)));
    return views.sort((a, b) => a.name.localeCompare(b.name));
  }

  list(c: SchoolCtx, q: StaffFilter): Promise<StaffListItem[]> {
    return this.run(c, async (tx) =>
      (await this.find(tx, c.who.schoolId, q)).map(
        ({ joinedOn: _j, gender: _g, dateOfBirth: _d, qualification: _q, address: _a, classes: _c, ...item }) => item,
      ),
    );
  }

  /** The staff list as an Excel sheet, with what each one teaches this year. */
  export(c: SchoolCtx, q: StaffFilter) {
    return this.run(c, async (tx) => {
      const [school, staff] = await Promise.all([
        tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true } }),
        this.find(tx, c.who.schoolId, q),
      ]);
      const data = await listWorkbook({
        sheet: "Staff",
        school: school.name,
        columns: [
          { header: "Name", width: 26 },
          { header: "Employee no.", width: 14 },
          { header: "Role", width: 18 },
          { header: "Designation", width: 20 },
          { header: "Department", width: 16 },
          { header: "Mobile", width: 14 },
          { header: "Email", width: 28 },
          { header: "Status", width: 11 },
          { header: "Class teacher of", width: 18 },
          { header: "Subjects taught", width: 40 },
          { header: "Joined on", width: 13, type: "date" },
          { header: "Qualification", width: 22 },
          { header: "Last signed in", width: 17, type: "datetime" },
        ],
        rows: staff.map((m) => [
          m.name,
          m.employeeNo,
          m.role.name,
          m.designation,
          m.department,
          m.phone?.replace(/^\+91/, "") ?? null,
          m.email,
          m.status === "active" ? "Active" : "Suspended",
          m.classTeacherOf.join(", ") || null,
          m.classes
            .filter((x) => x.kind === "subject_teacher")
            .map((x) => `${x.subject} (${x.label})`)
            .join(", ") || null,
          m.joinedOn,
          m.qualification,
          m.lastSignInAt,
        ]),
      });
      return { data, fileName: "Staff.xlsx", count: staff.length };
    });
  }

  get(c: SchoolCtx, id: string): Promise<StaffDetail> {
    return this.run(c, async (tx) => this.view(await this.findMember(tx, c.who.schoolId, id)));
  }

  /** The school's staff roles, with how many active staff hold each and whether the caller may give it. */
  roles(c: SchoolCtx): Promise<StaffRoleOption[]> {
    return this.run(c, async (tx) => {
      const roles = await tx.role.findMany({
        where: { schoolId: c.who.schoolId, audience: "staff" },
        include: { permissions: true, _count: { select: { memberships: { where: { status: "active" } } } } },
        orderBy: { name: "asc" },
      });
      const manager = can(c.who, "staff.manage");
      return roles.map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        key: r.key,
        description: r.description,
        count: r._count.memberships,
        mayGive: manager && (can(c.who, "roles.manage") || !this.beyond(c, r.permissions).length),
      }));
    });
  }

  /** What a role grants that the caller doesn't hold (or holds only for their own classes). */
  private beyond(c: SchoolCtx, grants: { permission: string; scope: string }[]) {
    return grants.filter((g) => {
      const mine = c.who.permissions[g.permission as keyof typeof c.who.permissions];
      return !mine || (g.scope === "all" && mine === "assigned");
    });
  }

  /** Lock-out of privilege: a role may be given only by someone who holds everything it grants. */
  private async assertMayGive(tx: Tx, c: SchoolCtx, roleId: string) {
    if (!UUID.test(roleId)) throw Errors.notFound("Role");
    const role = await tx.role.findFirst({ where: { id: roleId, schoolId: c.who.schoolId }, include: { permissions: true } });
    if (!role) throw Errors.notFound("Role");
    if (role.audience !== "staff") throw Errors.validation("Pick a staff role. Students and parents get access from their admission record.");
    if (can(c.who, "roles.manage")) return role;
    if (this.beyond(c, role.permissions).length)
      throw Errors.forbidden(`give the ${role.name} role: it can do things you can't. Ask someone who manages roles`);
    return role;
  }

  private profileData(input: Profile) {
    const data: Record<string, unknown> = {};
    for (const k of PROFILE_KEYS) {
      const v = input[k];
      if (v === undefined) continue;
      data[k] = DATE_KEYS.has(k) ? dayDate(v as string | null) : v;
    }
    return data;
  }

  private async checkEmployeeNo(tx: Tx, schoolId: string, employeeNo: string | null | undefined, exceptMembershipId?: string) {
    if (!employeeNo) return;
    const clash = await tx.staffProfile.findFirst({
      where: { schoolId, employeeNo, membershipId: exceptMembershipId ? { not: exceptMembershipId } : undefined },
      include: { membership: { include: { user: { select: { name: true } } } } },
    });
    if (clash) throw Errors.conflict("EMPLOYEE_NO_TAKEN", `Employee number ${employeeNo} is ${clash.membership.user.name}'s.`);
  }

  add(c: SchoolCtx, input: NewStaff): Promise<AddStaffResult> {
    return this.run(c, async (tx) => {
      const r = await this.addIn(tx, c, input);
      return {
        staff: await this.view(await this.findMember(tx, c.who.schoolId, r.membershipId)),
        existingPerson: r.existingPerson,
        temporaryPassword: r.temporaryPassword,
      };
    });
  }

  /** Add one member of staff inside the caller's school transaction (the form, and each row of an Excel import). */
  async addIn(tx: Tx, c: SchoolCtx, input: NewStaff, opts: { audit?: boolean } = {}) {
    const schoolId = c.who.schoolId;
    const role = await this.assertMayGive(tx, c, input.roleId);
    await this.checkEmployeeNo(tx, schoolId, input.employeeNo);
    const byEmail = input.email ? await tx.user.findUnique({ where: { email: input.email } }) : null;
    const byPhone = input.phone ? await tx.user.findUnique({ where: { phone: input.phone } }) : null;
    if (byEmail && byPhone && byEmail.id !== byPhone.id)
      throw Errors.conflict("PERSON_MISMATCH", "That email and that mobile number belong to two different people.");
    const existing = byEmail ?? byPhone;
    if (existing && !existing.active) throw Errors.conflict("PERSON_INACTIVE", `${existing.name}'s account is switched off. Ask support to switch it on.`);
    let temporary: string | null = null;
    let userId: string;
    if (existing) userId = existing.id;
    else {
      // a mobile number signs in by SMS code; an email alone needs a first password
      if (!input.phone) temporary = temporaryPassword();
      const u = await tx.user.create({
        data: {
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          passwordHash: temporary ? await hashPassword(temporary) : null,
          mustChangePassword: Boolean(temporary),
        },
      });
      userId = u.id;
    }
    const staffAlready = await tx.membership.findFirst({
      where: { schoolId, userId, role: { audience: "staff" } },
      include: { role: { select: { name: true } } },
    });
    if (staffAlready)
      throw Errors.conflict(
        "ALREADY_STAFF",
        `${existing?.name ?? input.name} is already on the staff as ${staffAlready.role.name}. Change their role from their profile.`,
      );
    const m = await tx.membership.create({ data: { schoolId, userId, roleId: role.id } });
    const profile = this.profileData(input);
    await tx.staffProfile.create({ data: { schoolId, membershipId: m.id, ...profile } });
    if (opts.audit !== false) {
      await auditBy(tx, c, {
        action: "staff.add",
        entity: "membership",
        entityId: m.id,
        subject: existing?.name ?? input.name,
        after: {
          role: role.name,
          employeeNo: input.employeeNo ?? null,
          designation: input.designation ?? null,
          existingPerson: Boolean(existing),
          temporaryPassword: Boolean(temporary),
        },
      });
    }
    return { membershipId: m.id, existingPerson: Boolean(existing), temporaryPassword: temporary };
  }

  updateProfile(c: SchoolCtx, id: string, input: Profile): Promise<StaffDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const m = await this.findMember(tx, schoolId, id);
      await this.checkEmployeeNo(tx, schoolId, input.employeeNo, m.id);
      const p = m.staffProfile;
      const data = this.profileData(input);
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(data)) {
        const old = p ? (p as Record<string, unknown>)[k] : null;
        const oldV = DATE_KEYS.has(k) ? isoDay(old as Date | null) : (old ?? null);
        const newV = DATE_KEYS.has(k) ? isoDay(v as Date | null) : v;
        if (oldV === newV) delete data[k];
        else {
          before[k] = oldV;
          after[k] = newV;
        }
      }
      if (Object.keys(data).length) {
        await tx.staffProfile.upsert({
          where: { schoolId_membershipId: { schoolId, membershipId: m.id } },
          create: { schoolId, membershipId: m.id, ...data },
          update: data,
        });
        await auditBy(tx, c, { action: "staff.update", entity: "membership", entityId: m.id, subject: m.user.name, before, after });
      }
      return this.view(await this.findMember(tx, schoolId, m.id));
    });
  }

  setPhoto(c: SchoolCtx, id: string, input: AttachFile): Promise<StaffDetail> {
    return this.putPhoto(c, id, input, "staff.photo");
  }

  private putPhoto(c: SchoolCtx, id: string, input: AttachFile, action: "staff.photo" | "profile.photo"): Promise<StaffDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const m = await this.findMember(tx, schoolId, id);
      const old = m.staffProfile?.photoFileId ?? null;
      const file = await this.files.confirmUpload(tx, schoolId, { purpose: "staff-photo", ...input, uploadedBy: c.who.userId, replacesId: old });
      if (old) await tx.file.update({ where: { id: old }, data: { deletedAt: new Date() } });
      await tx.staffProfile.upsert({
        where: { schoolId_membershipId: { schoolId, membershipId: m.id } },
        create: { schoolId, membershipId: m.id, photoFileId: file.id },
        update: { photoFileId: file.id },
      });
      await auditBy(tx, c, {
        action,
        entity: "membership",
        entityId: m.id,
        subject: m.user.name,
        before: { photo: Boolean(old) },
        after: { photo: true },
      });
      return this.view(await this.findMember(tx, schoolId, m.id));
    });
  }

  /* ------------------------------------------------------------ their own */

  /** Only staff have a staff profile; a parent or student is told there is none. */
  private ownOnly(c: SchoolCtx) {
    if (c.who.audience !== "staff") throw Errors.notFound("Staff profile");
  }

  /** The signed-in member of staff's own profile: what the school keeps, and what they teach this year. */
  mine(c: SchoolCtx): Promise<StaffDetail> {
    this.ownOnly(c);
    return this.get(c, c.who.membershipId);
  }

  /** Their own address (the rest of the profile, and their sign-in, the office changes). */
  updateMine(c: SchoolCtx, input: z.output<typeof MyProfileInput>): Promise<StaffDetail> {
    this.ownOnly(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const m = await this.findMember(tx, schoolId, c.who.membershipId);
      const before = m.staffProfile?.address ?? null;
      const address = input.address ?? null;
      if (before !== address) {
        await tx.staffProfile.upsert({
          where: { schoolId_membershipId: { schoolId, membershipId: m.id } },
          create: { schoolId, membershipId: m.id, address },
          update: { address },
        });
        await auditBy(tx, c, {
          action: "profile.update",
          entity: "membership",
          entityId: m.id,
          subject: m.user.name,
          before: { address: before },
          after: { address },
        });
      }
      return this.view(await this.findMember(tx, schoolId, m.id));
    });
  }

  /** Where the app sends their new photo (straight to the school's store). */
  myPhotoUpload(c: SchoolCtx, input: MyPhotoUpload) {
    this.ownOnly(c);
    return this.files.createUpload(c.who.schoolId, { purpose: "staff-photo", contentType: input.contentType, size: input.size, name: input.name });
  }

  /** Their new photo, once uploaded: it shows on their profile in the panel and the app. */
  setMyPhoto(c: SchoolCtx, input: MyPhotoConfirm): Promise<StaffDetail> {
    this.ownOnly(c);
    return this.putPhoto(c, c.who.membershipId, input, "profile.photo");
  }
}
