import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  type AddMemberResult,
  AUDIT_EXPORT_LIMIT,
  type AuditEntryView,
  formatPhone,
  type MemberPassword,
  type AuditPage,
  type CreateRole,
  type GrantScope,
  inPlan,
  isPermission,
  permissionInfo,
  type RoleDetail,
  type RoleSummary,
  type SignInSettings,
  type SignInSettingsView,
  type UpdateSignInSettings,
  type TeamMember,
  type UpdateRole,
} from "@erp/contracts";
import { audit, hashPassword } from "@erp/db";
import { AppError, Errors } from "../common/errors";
import { DB, type Db, type Tx } from "../db/db.module";
import type { SchoolAccess } from "../auth/access";
import { temporaryPassword } from "../console/temp-password";
import { SignInLimits } from "../auth/limits";
import { listWorkbook } from "../people/excel";
import { AUDIT_COLUMNS, auditFileName, auditNote, auditRow } from "./audit-sheet";

export type Ctx = { who: SchoolAccess; ip: string | null; requestId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER = ["school_admin", "principal", "accountant", "front_office", "teacher", "student", "parent"];

export const lastAdmin = () =>
  new AppError(
    "LAST_ADMIN",
    "At least one active person must keep “Manage roles and team access”. Give it to someone else first.",
    HttpStatus.CONFLICT,
  );

/**
 * Roles and who holds them, within one school (always the signed-in
 * person's). Every change is audited with the before and after, and none may
 * leave the school without an active person who can manage roles.
 */
@Injectable()
export class RolesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly limits: SignInLimits,
  ) {}

  private run<T>(c: Ctx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private log(tx: Tx, c: Ctx, e: { action: string; entity: string; entityId: string; subject: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null }) {
    return audit(tx, c.who.schoolId, { ...e, actorId: c.who.userId, actorType: "user", ip: c.ip, requestId: c.requestId });
  }

  /** The lock-out guard: run after a change, inside its transaction. */
  async assertManagerRemains(tx: Tx, schoolId: string) {
    const n = await tx.membership.count({
      where: { schoolId, status: "active", user: { active: true }, role: { permissions: { some: { permission: "roles.manage" } } } },
    });
    if (n === 0) throw lastAdmin();
  }

  private async findRole(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Role");
    const role = await tx.role.findFirst({ where: { id, schoolId }, include: { permissions: { select: { permission: true, scope: true } } } });
    if (!role) throw Errors.notFound("Role");
    return role;
  }

  /* ------------------------------------------------------------------ roles */

  async list(c: Ctx): Promise<RoleSummary[]> {
    return this.run(c, async (tx) => {
      const roles = await tx.role.findMany({
        where: { schoolId: c.who.schoolId },
        include: {
          permissions: { select: { permission: true } },
          memberships: {
            where: { status: "active" },
            select: { id: true, userId: true, user: { select: { name: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      });
      return roles
        .map((r) => ({
          id: r.id,
          key: r.key,
          name: r.name,
          description: r.description,
          color: r.color,
          audience: r.audience,
          editable: r.editable,
          permissionCount: r.permissions.filter((p) => inPlan(p.permission, c.who.modules)).length,
          memberCount: r.memberships.length,
          members: r.memberships.slice(0, 5).map((m) => ({ membershipId: m.id, userId: m.userId, name: m.user.name })),
        }))
        .sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name));
    });
  }

  async get(c: Ctx, id: string): Promise<RoleDetail> {
    return this.run(c, async (tx) => {
      const r = await this.findRole(tx, c.who.schoolId, id);
      const members = await tx.membership.findMany({
        where: { schoolId: c.who.schoolId, roleId: r.id, status: "active" },
        select: { id: true, userId: true, user: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      });
      return {
        id: r.id,
        key: r.key,
        name: r.name,
        description: r.description,
        color: r.color,
        audience: r.audience,
        editable: r.editable,
        permissionCount: r.permissions.filter((p) => inPlan(p.permission, c.who.modules)).length,
        memberCount: members.length,
        members: members.map((m) => ({ membershipId: m.id, userId: m.userId, name: m.user.name })),
        grants: Object.fromEntries(r.permissions.filter((p) => isPermission(p.permission)).map((p) => [p.permission, p.scope])),
        modules: c.who.modules,
      };
    });
  }

  async create(c: Ctx, input: CreateRole) {
    const id = await this.run(c, async (tx) => {
      await this.uniqueName(tx, c.who.schoolId, input.name);
      let grants: { permission: string; scope: GrantScope }[] = [];
      if (input.copyFrom) {
        const from = await this.findRole(tx, c.who.schoolId, input.copyFrom);
        if (from.audience !== "staff") throw Errors.validation("Only a staff role can be copied.");
        grants = from.permissions.filter((p) => inPlan(p.permission, c.who.modules));
      }
      const role = await tx.role.create({
        data: { schoolId: c.who.schoolId, name: input.name, description: input.description ?? null, color: input.color, audience: "staff", editable: true },
      });
      if (grants.length) await tx.rolePermission.createMany({ data: grants.map((g) => ({ schoolId: c.who.schoolId, roleId: role.id, permission: g.permission, scope: g.scope })) });
      await this.log(tx, c, { action: "role.create", entity: "role", entityId: role.id, subject: role.name, after: { name: role.name, color: role.color, permissions: grants.length } });
      return role.id;
    });
    return this.get(c, id);
  }

  private async uniqueName(tx: Tx, schoolId: string, name: string, exceptId?: string) {
    const clash = await tx.role.findFirst({ where: { schoolId, name: { equals: name, mode: "insensitive" }, NOT: exceptId ? { id: exceptId } : undefined } });
    if (clash) throw Errors.conflict("ROLE_NAME_TAKEN", `There is already a role called “${clash.name}”.`);
  }

  async update(c: Ctx, id: string, input: UpdateRole) {
    await this.run(c, async (tx) => {
      const r = await this.findRole(tx, c.who.schoolId, id);
      if (!r.editable) throw Errors.conflict("ROLE_FIXED", `${r.name} is a fixed role: families' access comes from their link to a student.`);
      if (input.name) await this.uniqueName(tx, c.who.schoolId, input.name, r.id);
      const data = { name: input.name ?? r.name, description: input.description === undefined ? r.description : input.description, color: input.color ?? r.color };
      await tx.role.update({ where: { id: r.id }, data });
      await this.log(tx, c, {
        action: "role.update",
        entity: "role",
        entityId: r.id,
        subject: data.name,
        before: { name: r.name, description: r.description, color: r.color },
        after: data,
      });
    });
    return this.get(c, id);
  }

  /**
   * Replace a role's permissions. Only permissions in the school's plan can
   * be given; ones the role already holds outside the plan are kept as they
   * are (they come back if the plan is upgraded). "Own classes only" is
   * allowed only where it means something.
   */
  async setGrants(c: Ctx, id: string, grants: Record<string, GrantScope>) {
    await this.run(c, async (tx) => {
      const r = await this.findRole(tx, c.who.schoolId, id);
      if (!r.editable) throw Errors.conflict("ROLE_FIXED", `${r.name} is a fixed role: families' access comes from their link to a student.`);
      const problems: string[] = [];
      for (const [key, scope] of Object.entries(grants)) {
        const info = permissionInfo(key);
        if (!info) problems.push(`${key} isn't a permission.`);
        else if (!inPlan(key, c.who.modules)) problems.push(`“${info.label}” isn't part of your school's plan.`);
        else if (scope === "assigned" && !info.assignable) problems.push(`“${info.label}” can't be limited to own classes.`);
      }
      if (problems.length) throw new AppError("NOT_ALLOWED", problems[0]!, HttpStatus.UNPROCESSABLE_ENTITY, problems);

      const before = Object.fromEntries(r.permissions.map((p) => [p.permission, p.scope]));
      const kept = r.permissions.filter((p) => !inPlan(p.permission, c.who.modules));
      const next = { ...Object.fromEntries(kept.map((p) => [p.permission, p.scope])), ...grants };
      await tx.rolePermission.deleteMany({ where: { schoolId: c.who.schoolId, roleId: r.id } });
      await tx.rolePermission.createMany({
        data: Object.entries(next).map(([permission, scope]) => ({ schoolId: c.who.schoolId, roleId: r.id, permission, scope })),
      });
      await this.assertManagerRemains(tx, c.who.schoolId);
      const added = Object.keys(next).filter((k) => before[k] !== next[k]);
      const removed = Object.keys(before).filter((k) => !(k in next));
      await this.log(tx, c, {
        action: "role.permissions",
        entity: "role",
        entityId: r.id,
        subject: r.name,
        before: { permissions: Object.fromEntries([...added, ...removed].filter((k) => k in before).map((k) => [k, before[k]])) },
        after: { permissions: Object.fromEntries([...added, ...removed].filter((k) => k in next).map((k) => [k, next[k]])) },
      });
    });
    return this.get(c, id);
  }

  async remove(c: Ctx, id: string) {
    await this.run(c, async (tx) => {
      const r = await this.findRole(tx, c.who.schoolId, id);
      if (r.key) throw Errors.conflict("ROLE_DEFAULT", `${r.name} is one of the school's default roles and can't be deleted. You can change its permissions.`);
      const used = await tx.membership.count({ where: { schoolId: c.who.schoolId, roleId: r.id } });
      if (used > 0) throw Errors.conflict("ROLE_IN_USE", `${used} ${used === 1 ? "person has" : "people have"} this role. Give them another role first.`);
      await tx.role.delete({ where: { id: r.id } });
      await this.log(tx, c, { action: "role.delete", entity: "role", entityId: r.id, subject: r.name, before: { name: r.name, permissions: r.permissions.length } });
    });
  }

  /* ------------------------------------------------------------------- team */

  async team(c: Ctx, q: { audience: "staff" | "student" | "parent"; q?: string; roleId?: string }): Promise<TeamMember[]> {
    return this.run(c, async (tx) => {
      const rows = await tx.membership.findMany({
        where: {
          schoolId: c.who.schoolId,
          role: { audience: q.audience },
          roleId: q.roleId,
          user: q.q
            ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { email: { contains: q.q.toLowerCase() } }, { phone: { contains: q.q.replace(/\D/g, "") || q.q } }] }
            : undefined,
        },
        include: { user: { select: { name: true, email: true, phone: true } }, role: { select: { id: true, name: true, color: true, key: true } } },
        orderBy: [{ status: "asc" }, { user: { name: "asc" } }],
        take: 500,
      });
      const devices = await tx.refreshToken.groupBy({
        by: ["membershipId"],
        where: { schoolId: c.who.schoolId, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() }, membershipId: { in: rows.map((r) => r.id) } },
        _count: { _all: true },
      });
      const count = new Map(devices.map((d) => [d.membershipId, d._count._all]));
      return rows.map((m) => this.member(m, count.get(m.id) ?? 0, c.who.userId));
    });
  }

  private member(
    m: { id: string; userId: string; status: "active" | "suspended"; lastSeenAt: Date | null; createdAt: Date; user: { name: string; email: string | null; phone: string | null }; role: { id: string; name: string; color: string; key: string | null } },
    devices: number,
    me: string,
  ): TeamMember {
    return {
      membershipId: m.id,
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      phone: m.user.phone,
      role: m.role,
      status: m.status,
      lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
      createdAt: m.createdAt.toISOString(),
      devices,
      isYou: m.userId === me,
    };
  }

  private async findMember(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Person");
    const m = await tx.membership.findFirst({
      where: { id, schoolId },
      include: { user: { select: { name: true, email: true, phone: true } }, role: { select: { id: true, name: true, color: true, key: true, audience: true } } },
    });
    if (!m) throw Errors.notFound("Person");
    return m;
  }

  async addMember(c: Ctx, input: { name: string; email?: string; phone?: string; roleId: string; password?: string }): Promise<AddMemberResult> {
    const passwordHash = input.password ? await hashPassword(input.password) : null;
    return this.run(c, async (tx) => {
      const role = await this.findRole(tx, c.who.schoolId, input.roleId);
      if (role.audience !== "staff") throw Errors.validation("Students and parents get access from their admission record, not from here.");

      const byEmail = input.email ? await tx.user.findUnique({ where: { email: input.email } }) : null;
      const byPhone = input.phone ? await tx.user.findUnique({ where: { phone: input.phone } }) : null;
      if (byEmail && byPhone && byEmail.id !== byPhone.id) {
        throw Errors.conflict("PERSON_MISMATCH", "That email and that mobile number belong to two different people.");
      }
      const existing = byEmail ?? byPhone;
      let userId: string;
      let passwordSet = false;
      if (existing) {
        // someone who already has an account (another school, or a parent here): add them as they are
        userId = existing.id;
      } else {
        const created = await tx.user.create({ data: { name: input.name, email: input.email ?? null, phone: input.phone ?? null, passwordHash } });
        userId = created.id;
        passwordSet = Boolean(passwordHash);
      }
      const dup = await tx.membership.findFirst({ where: { schoolId: c.who.schoolId, userId, roleId: role.id } });
      if (dup) throw Errors.conflict("ALREADY_MEMBER", `${existing?.name ?? input.name} already has the ${role.name} role here.`);
      const m = await tx.membership.create({ data: { schoolId: c.who.schoolId, userId, roleId: role.id } });
      await this.log(tx, c, {
        action: "member.add",
        entity: "membership",
        entityId: m.id,
        subject: existing?.name ?? input.name,
        after: { role: role.name, existingPerson: Boolean(existing), passwordSet },
      });
      const full = await this.findMember(tx, c.who.schoolId, m.id);
      return { member: this.member(full, 0, c.who.userId), existingPerson: Boolean(existing), passwordSet };
    });
  }

  async updateMember(c: Ctx, id: string, input: { roleId?: string; status?: "active" | "suspended" }): Promise<TeamMember> {
    return this.run(c, async (tx) => {
      const m = await this.findMember(tx, c.who.schoolId, id);
      if (m.role.audience !== "staff") throw Errors.validation("Students' and parents' access is managed from their admission record.");
      if (input.roleId && input.roleId !== m.roleId) {
        const role = await this.findRole(tx, c.who.schoolId, input.roleId);
        if (role.audience !== "staff") throw Errors.validation("Pick a staff role.");
        const dup = await tx.membership.findFirst({ where: { schoolId: c.who.schoolId, userId: m.userId, roleId: role.id } });
        if (dup) throw Errors.conflict("ALREADY_MEMBER", `${m.user.name} already has the ${role.name} role here.`);
        await tx.membership.update({ where: { id: m.id }, data: { roleId: role.id } });
        await this.log(tx, c, { action: "member.role", entity: "membership", entityId: m.id, subject: m.user.name, before: { role: m.role.name }, after: { role: role.name } });
      }
      if (input.status && input.status !== m.status) {
        await tx.membership.update({ where: { id: m.id }, data: { status: input.status } });
        if (input.status === "suspended") {
          await tx.refreshToken.updateMany({ where: { schoolId: c.who.schoolId, membershipId: m.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "suspended" } });
        }
        await this.log(tx, c, { action: "member.status", entity: "membership", entityId: m.id, subject: m.user.name, before: { status: m.status }, after: { status: input.status } });
      }
      await this.assertManagerRemains(tx, c.who.schoolId);
      const full = await this.findMember(tx, c.who.schoolId, m.id);
      const devices = await tx.refreshToken.count({ where: { schoolId: c.who.schoolId, membershipId: m.id, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } } });
      return this.member(full, devices, c.who.userId);
    });
  }

  /**
   * How long the admin panel waits, without use, before signing staff out;
   * whether it asks for a code after the password; and the staff with no
   * mobile number, who can't get the code and sign in with the password alone.
   */
  signInSettings(c: Ctx): Promise<SignInSettingsView> {
    return this.run(c, (tx) => this.signInView(tx, c.who.schoolId));
  }

  private async signInView(tx: Tx, schoolId: string): Promise<SignInSettingsView> {
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { idleMinutes: true, signInCode: true } });
    const noMobile = await tx.membership.findMany({
      where: { schoolId, status: "active", role: { audience: "staff" }, user: { phone: null, active: true } },
      select: { user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    });
    return {
      idleMinutes: school.idleMinutes as SignInSettings["idleMinutes"],
      signInCode: school.signInCode,
      withoutMobile: { count: noMobile.length, names: noMobile.slice(0, 5).map((m) => m.user.name) },
    };
  }

  async setSignInSettings(c: Ctx, input: UpdateSignInSettings): Promise<SignInSettingsView> {
    return this.run(c, async (tx) => {
      const before = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { idleMinutes: true, signInCode: true } });
      if (input.idleMinutes !== undefined && before.idleMinutes !== input.idleMinutes) {
        await tx.school.update({ where: { id: c.who.schoolId }, data: { idleMinutes: input.idleMinutes } });
        await this.log(tx, c, { action: "team.idle", entity: "school", entityId: c.who.schoolId, subject: "Signing out when idle", before: { idleMinutes: before.idleMinutes }, after: { idleMinutes: input.idleMinutes } });
      }
      if (input.signInCode !== undefined && before.signInCode !== input.signInCode) {
        await tx.school.update({ where: { id: c.who.schoolId }, data: { signInCode: input.signInCode } });
        await this.log(tx, c, { action: "team.sign_in_code", entity: "school", entityId: c.who.schoolId, subject: "Code after the password", before: { signInCode: before.signInCode }, after: { signInCode: input.signInCode } });
      }
      return this.signInView(tx, c.who.schoolId);
    });
  }

  /** A lost phone: end every sign-in of this person's role here. */
  async signOutMember(c: Ctx, id: string) {
    await this.run(c, async (tx) => {
      const m = await this.findMember(tx, c.who.schoolId, id);
      const r = await tx.refreshToken.updateMany({ where: { schoolId: c.who.schoolId, membershipId: m.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "signed_out_by_admin" } });
      await this.log(tx, c, { action: "member.sign_out", entity: "membership", entityId: m.id, subject: m.user.name, after: { devices: r.count } });
    });
  }

  /**
   * A forgotten password: a new temporary one, shown once to the admin, which
   * the person replaces at their next sign-in to the admin panel. Only for
   * staff who belong to this school alone (a person who also uses another
   * school keeps their password theirs: they sign in with an SMS code and
   * change it in Account), never your own, and it ends all their sign-ins.
   */
  async setMemberPassword(c: Ctx, id: string): Promise<MemberPassword> {
    const m = await this.run(c, (tx) => this.findMember(tx, c.who.schoolId, id));
    if (m.role.audience !== "staff") throw Errors.validation("Students' and parents' sign-in is managed from their admission record.");
    if (m.userId === c.who.userId) throw Errors.validation("Change your own password in My profile.");
    const elsewhere = await this.db.user(m.userId, (tx) => tx.membership.count({ where: { userId: m.userId, schoolId: { not: c.who.schoolId } } }));
    if (elsewhere > 0) {
      throw new AppError(
        "USES_ANOTHER_SCHOOL",
        `${m.user.name} also uses another school, so their password is theirs to change. ${m.user.phone ? "They can sign in with an SMS code to their mobile number, then set a new one in My profile with a code instead of the old password." : "Their account has no mobile number for an SMS code, so ask support to help."}`,
        HttpStatus.CONFLICT,
      );
    }
    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);
    return this.run(c, async (tx) => {
      await tx.user.update({ where: { id: m.userId }, data: { passwordHash, mustChangePassword: true } });
      const r = await tx.refreshToken.updateMany({ where: { schoolId: c.who.schoolId, userId: m.userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "password_set_by_admin" } });
      await this.log(tx, c, { action: "member.password", entity: "membership", entityId: m.id, subject: m.user.name, after: { devices: r.count } });
      // a lock from wrong attempts would stop the new password working for 15 minutes
      for (const key of [m.user.email, m.user.phone]) if (key) await this.limits.clear("pw", key);
      return { login: m.user.email ?? formatPhone(m.user.phone), password };
    });
  }

  /* ------------------------------------------------------------------ audit */

  async audit(c: Ctx, q: { q?: string; entity?: string; action?: string; actorId?: string; from?: string; to?: string; cursor?: string; limit: number }): Promise<AuditPage> {
    return this.run(c, async (tx) => {
      const rows = await tx.auditLog.findMany({
        where: {
          schoolId: c.who.schoolId,
          entity: q.entity,
          action: q.action ? { startsWith: q.action } : undefined,
          actorId: q.actorId,
          createdAt: { gte: q.from ? new Date(`${q.from}T00:00:00+05:30`) : undefined, lt: q.to ? new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + 86_400_000) : undefined },
          id: q.cursor ? { lt: q.cursor } : undefined,
        },
        orderBy: { id: "desc" },
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      const userIds = [...new Set(page.filter((r) => r.actorType === "user" && r.actorId).map((r) => r.actorId!))];
      const platformIds = [...new Set(page.filter((r) => r.actorType === "platform" && r.actorId).map((r) => r.actorId!))];
      const users = new Map((await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      const staff = new Map((await tx.platformUser.findMany({ where: { id: { in: platformIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      let items: AuditEntryView[] = page.map((r) => ({
        id: r.id,
        at: r.createdAt.toISOString(),
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        subject: r.subject,
        actor: {
          id: r.actorId,
          type: r.actorType,
          name: r.actorType === "platform" ? `${staff.get(r.actorId ?? "") ?? "Platform team"} (platform)` : r.actorType === "system" ? "System" : (users.get(r.actorId ?? "") ?? "Someone removed"),
        },
        before: r.before ?? null,
        after: r.after ?? null,
        ip: r.ip,
      }));
      if (q.q) {
        const needle = q.q.toLowerCase();
        items = items.filter((i) => `${i.actor.name} ${i.subject ?? ""} ${i.action} ${JSON.stringify(i.before)} ${JSON.stringify(i.after)}`.toLowerCase().includes(needle));
      }
      return { items, nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null };
    });
  }

  /** The log as an Excel sheet: the same filters as the page, newest first, at most AUDIT_EXPORT_LIMIT entries. */
  async auditExport(c: Ctx, q: { q?: string; entity?: string; action?: string; actorId?: string; from?: string; to?: string }) {
    const page = await this.audit(c, { ...q, limit: AUDIT_EXPORT_LIMIT });
    const school = await this.run(c, (tx) => tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }));
    // the person filtered on, named from this school's own entries only (an id from elsewhere names no one)
    const person = q.actorId ? (page.items.find((i) => i.actor.id === q.actorId)?.actor.name ?? "the person chosen") : null;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: school.timezone }).format(new Date());
    const data = await listWorkbook({
      sheet: "Audit log",
      school: school.name,
      timeZone: school.timezone,
      columns: AUDIT_COLUMNS,
      rows: page.items.map(auditRow),
      note: auditNote(page.items.length, page.nextCursor !== null, q, person),
    });
    return { data, fileName: auditFileName(q, today) };
  }
}

function rank(key: string | null) {
  const i = key ? ORDER.indexOf(key) : -1;
  return i < 0 ? 50 : i;
}
